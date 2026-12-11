import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { isLocale } from "@/src/lib/translations";
import {
  changeOrganization,
  getOrganizationView,
} from "@/src/services/organizations";

type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return response({ status: "invalid" }, 400);
    const view = await getOrganizationView(session.user.id, id.toLowerCase());
    if (view.invalidSelection) return response({ status: "notFound" }, 404);
    if (!view.selected) return response({ status: "forbidden" }, 403);
    return response({ organization: view.selected }, 200);
  } catch (error) {
    console.error("Organization lookup failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return response({ status: "invalid" }, 400);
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
    if (!Array.isArray(input.languages) || !input.languages.every((language) => typeof language === "string" && isLocale(language))) {
      return response({ status: "invalid" }, 400);
    }
    const result = await changeOrganization(session.user.id, {
      kind: "languages",
      tenantId: id.toLowerCase(),
      languages: input.languages,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      default:
        console.error("Unexpected organization update result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Organization update failed:", error);
    return response({ status: "error" }, 500);
  }
}
