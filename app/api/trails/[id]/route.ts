import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { changeTrail, getTrails } from "@/src/services/trails/trails";

type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const difficulties = ["easy", "moderate", "hard", "very_hard", "extreme"];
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
    const result = await getTrails(session.user.id, tenantId.toLowerCase());
    if (result.status === "forbidden") return response(result, 403);
    const trail = result.trails
      .find((item) => item.id.toLowerCase() === id.toLowerCase());
    return trail ? response({ trail }, 200) : response({ status: "notFound" }, 404);
  } catch (error) {
    console.error("Trail lookup failed:", error);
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
        typeof input.en !== "string" || typeof input.fr !== "string" ||
        typeof input.difficulty !== "string" || !difficulties.includes(input.difficulty) ||
        typeof input.dogsAllowed !== "boolean" || typeof input.bikesAllowed !== "boolean" ||
        typeof input.isPublic !== "boolean" ||
        (input.parentId !== null && (typeof input.parentId !== "string" || !uuidPattern.test(input.parentId)))) {
      return response({ status: "invalid" }, 400);
    }
    const result = await changeTrail(session.user.id, {
      kind: "save", tenantId: input.tenantId.toLowerCase(), id: id.toLowerCase(),
      parentId: input.parentId as string | null, en: input.en, fr: input.fr, difficulty: input.difficulty,
      dogsAllowed: input.dogsAllowed, bikesAllowed: input.bikesAllowed, isPublic: input.isPublic,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        revalidatePath(`/trails/${id.toLowerCase()}`);
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "conflict": return response(result, 409);
      default:
        console.error("Unexpected trail update result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Trail update failed:", error);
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
    const result = await changeTrail(session.user.id, {
      kind: "archive", tenantId: tenantId.toLowerCase(), id: id.toLowerCase(),
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        revalidatePath(`/trails/${id.toLowerCase()}`);
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "conflict": return response(result, 409);
      default:
        console.error("Unexpected trail archive result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Trail archive failed:", error);
    return response({ status: "error" }, 500);
  }
}
