import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { isLocale } from "@/src/lib/translations";
import {
  createOrganization,
  getOrganizationView,
} from "@/src/services/organizations";

const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const view = await getOrganizationView(session.user.id);
    return response({ organizations: view.organizations }, 200);
  } catch (error) {
    console.error("Organization lookup failed:", error);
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
    if (typeof input.name !== "string" || !Array.isArray(input.languages) ||
        !input.languages.every((language) => typeof language === "string" && isLocale(language))) {
      return response({ status: "invalid" }, 400);
    }
    const result = await createOrganization(session.user.id, input.name, input.languages);
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 201);
      case "invalidLanguages":
      case "invalid":
        return response(result, 400);
      default:
        console.error("Unexpected organization creation result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Organization creation failed:", error);
    return response({ status: "error" }, 500);
  }
}
