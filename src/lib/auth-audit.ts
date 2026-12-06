import "server-only";
import { isIP } from "node:net";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { authenticationAuditEvents } from "../db/schema/audit";
import { createAuth, getAuth } from "./auth";

type AuthEvent =
  | "sign_up"
  | "sign_in"
  | "sign_out"
  | "change_password"
  | "verify_password"
  | "request_password_reset"
  | "reset_password"
  | "revoke_session"
  | "revoke_sessions"
  | "revoke_other_sessions";

class AuthResponseFailure {
  constructor(readonly response: Response) {}
}

const events: Record<string, AuthEvent> = {
  "/api/auth/sign-up/email": "sign_up",
  "/api/auth/sign-in/email": "sign_in",
  "/api/auth/sign-in/social": "sign_in",
  "/api/auth/sign-out": "sign_out",
  "/api/auth/change-password": "change_password",
  "/api/auth/verify-password": "verify_password",
  "/api/auth/request-password-reset": "request_password_reset",
  "/api/auth/reset-password": "reset_password",
  "/api/auth/revoke-session": "revoke_session",
  "/api/auth/revoke-sessions": "revoke_sessions",
  "/api/auth/revoke-other-sessions": "revoke_other_sessions",
};

function trustedHeader(request: Request, variable: string) {
  const name = process.env[variable];
  return name ? request.headers.get(name) : null;
}

function requestMetadata(request: Request) {
  const ip = trustedHeader(request, "AUDIT_CLIENT_IP_HEADER");
  const country = trustedHeader(request, "AUDIT_COUNTRY_HEADER");
  return {
    ipAddress: ip && isIP(ip) ? ip : null,
    country: country && /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : null,
    userAgent: request.headers.get("user-agent")?.slice(0, 1024) ?? null,
  };
}

async function attemptedIdentifier(request: Request, event: AuthEvent | undefined) {
  if (event !== "sign_in" && event !== "sign_up") return null;
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return null;
  const reader = request.clone().body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let body = "";
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 8192) {
      void reader.cancel();
      return null;
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
  body += decoder.decode();
  try {
    const data: unknown = JSON.parse(body);
    if (typeof data !== "object" || data === null || !("email" in data)) return null;
    return typeof data.email === "string" ? data.email.slice(0, 254) : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

async function responseActor(response: Response) {
  if (!response.ok) return null;
  const data: unknown = await response.clone().json();
  if (typeof data !== "object" || data === null || !("user" in data)) return null;
  const user = data.user;
  if (typeof user !== "object" || user === null || !("id" in user)) return null;
  return typeof user.id === "string" ? user.id : null;
}

export async function handleAuthPost(request: Request) {
  const event = events[new URL(request.url).pathname];
  const identifier = await attemptedIdentifier(request, event);
  const metadata = requestMetadata(request);
  let actorId: string | null = null;

  try {
    const currentSession = await getAuth().api.getSession({
      headers: request.headers,
      query: { disableRefresh: true },
    });
    actorId = currentSession?.user.id ?? null;
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${actorId ?? ""}, true)`);
      if (event === "sign_up" && !actorId) {
        await tx.execute(sql`select set_config('app.audit_self_registration', 'true', true)`);
      }

      const response = await createAuth(tx).handler(request);
      if (response.status >= 400) throw new AuthResponseFailure(response);
      if (event) {
        const responseUserId = event === "sign_in" || event === "sign_up"
          ? await responseActor(response)
          : null;
        await tx.insert(authenticationAuditEvents).values({
          event,
          outcome: "success",
          actorId: responseUserId ?? actorId,
          identifier,
          ...metadata,
          statusCode: response.status,
        });
      }
      return response;
    });
  } catch (error) {
    if (event) {
      try {
        await getDb().insert(authenticationAuditEvents).values({
          event,
          outcome: error instanceof AuthResponseFailure && error.response.status < 500
            ? "failure"
            : "error",
          actorId,
          identifier,
          ...metadata,
          statusCode: error instanceof AuthResponseFailure ? error.response.status : null,
        });
      } catch (auditError) {
        console.error("Failed to record authentication error:", auditError);
        throw auditError;
      }
    }
    if (error instanceof AuthResponseFailure) return error.response;
    throw error;
  }
}
