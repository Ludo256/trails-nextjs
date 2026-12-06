import "server-only";
import { headers } from "next/headers";
import { getAuth } from "./auth";

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Authentication is required.");
    this.name = "AuthenticationRequiredError";
  }
}

export async function getSession() {
  return getAuth().api.getSession({ headers: await headers() });
}

export async function requireSession() {
  const session = await getSession();

  if (!session) {
    throw new AuthenticationRequiredError();
  }

  return session;
}
