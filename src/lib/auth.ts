import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "../db/index";
import { account, session, user, verification } from "../db/schema/auth";

type AuthDatabase =
  | ReturnType<typeof getDb>
  | Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export function createAuth(database: AuthDatabase = getDb()) {
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (!authSecret || authSecret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters.");
  }

  const authUrl = process.env.BETTER_AUTH_URL;
  if (!authUrl) {
    throw new Error(
      "BETTER_AUTH_URL must be set to the canonical application URL.",
    );
  }

  return betterAuth({
    baseURL: authUrl,
    secret: authSecret,
    database: drizzleAdapter(database, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
    },
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth(): ReturnType<typeof createAuth> {
  auth ??= createAuth();
  return auth;
}
