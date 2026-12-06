import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/src/lib/auth";
import { handleAuthPost } from "@/src/lib/auth-audit";

export async function GET(request: Request) {
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request) {
  return handleAuthPost(request);
}
