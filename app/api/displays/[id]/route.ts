import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { changeDisplay, displayFields, getDisplays } from "@/src/services/displays/displays";

type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id } = await context.params;
    const tenantId = new URL(request.url).searchParams.get("tenantId");
    if (!uuidPattern.test(id) || !tenantId || !uuidPattern.test(tenantId)) return response({ status: "invalid" }, 400);
    const result = await getDisplays(session.user.id, tenantId.toLowerCase());
    if (result.status === "forbidden") return response(result, 403);
    const display = result.displays
      .find((item) => item.id.toLowerCase() === id.toLowerCase());
    return display ? response({ display }, 200) : response({ status: "notFound" }, 404);
  } catch (error) {
    console.error("Display lookup failed:", error);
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
    if (typeof input.tenantId !== "string" || !uuidPattern.test(input.tenantId) ||
        typeof input.en !== "string" || typeof input.fr !== "string" || typeof input.isPublic !== "boolean" ||
        !Array.isArray(input.trailIds) || !input.trailIds.every((trailId) => typeof trailId === "string" && uuidPattern.test(trailId))) {
      return response({ status: "invalid" }, 400);
    }
    if (displayFields.some((field) => typeof input[field] !== "boolean")) return response({ status: "invalid" }, 400);
    const flags = Object.fromEntries(displayFields.map((field) => [field, input[field] as boolean])) as Record<(typeof displayFields)[number], boolean>;
    const result = await changeDisplay(session.user.id, {
      kind: "save", tenantId: input.tenantId.toLowerCase(), id: id.toLowerCase(),
      en: input.en, fr: input.fr, trailIds: input.trailIds as string[], isPublic: input.isPublic, ...flags,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "conflict": return response(result, 409);
      default:
        console.error("Unexpected display update result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Display update failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id } = await context.params;
    const tenantId = new URL(request.url).searchParams.get("tenantId");
    if (!uuidPattern.test(id) || !tenantId || !uuidPattern.test(tenantId)) return response({ status: "invalid" }, 400);
    const result = await changeDisplay(session.user.id, {
      kind: "delete", tenantId: tenantId.toLowerCase(), id: id.toLowerCase(),
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "conflict": return response(result, 409);
      default:
        console.error("Unexpected display deletion result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Display deletion failed:", error);
    return response({ status: "error" }, 500);
  }
}
