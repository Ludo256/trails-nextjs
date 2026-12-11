import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { isLocale } from "@/src/lib/translations";
import { getDisplayLanguage, updateDisplayLanguage } from "@/src/services/preferences";

const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    return response({ displayLanguage: await getDisplayLanguage(session.user.id) }, 200);
  } catch (error) {
    console.error("User preference lookup failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function PUT(request: Request) {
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
    if (typeof input.displayLanguage !== "string" || !isLocale(input.displayLanguage)) {
      return response({ status: "invalid" }, 400);
    }
    await updateDisplayLanguage(session.user.id, input.displayLanguage);
    revalidatePath("/", "layout");
    return response({ status: "success" }, 200);
  } catch (error) {
    console.error("User preference update failed:", error);
    return response({ status: "error" }, 500);
  }
}
