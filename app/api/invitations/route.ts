import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import {
  acceptInvitation,
  declineInvitation,
  inspectInvitation,
} from "@/src/services/organizations";

const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get("token");
    if (!token) return response({ status: "invalid" }, 400);
    const details = await inspectInvitation(token);
    if (details.status === "invalid") return response(details, 400);
    if (details.status === "error") return response(details, 500);
    return response(details, 200);
  } catch (error) {
    console.error("Invitation lookup failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
      return response({ status: "unsupportedMediaType" }, 415);
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch (error) {
      if (error instanceof SyntaxError) return response({ status: "invalid" }, 400);
      throw error;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return response({ status: "invalid" }, 400);
    const input = body as Record<string, unknown>;
    if (typeof input.token !== "string" || (input.action !== "accept" && input.action !== "decline")) {
      return response({ status: "invalid" }, 400);
    }
    const result = input.action === "accept"
      ? await acceptInvitation(session.user.id, input.token)
      : await declineInvitation(session.user.id, input.token);
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalid":
      case "invalidInvitation":
        return response(result, 400);
      default:
        console.error("Unexpected invitation action result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Invitation action failed:", error);
    return response({ status: "error" }, 500);
  }
}
