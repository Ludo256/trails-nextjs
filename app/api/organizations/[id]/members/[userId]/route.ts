import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { changeOrganization } from "@/src/services/organizations";

type RouteContext = { params: Promise<{ id: string; userId: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id, userId } = await context.params;
    if (!uuidPattern.test(id) || typeof userId !== "string" || !userId) {
      return response({ status: "invalid" }, 400);
    }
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
    if (input.roleId !== null &&
        (typeof input.roleId !== "string" || !uuidPattern.test(input.roleId))) {
      return response({ status: "invalid" }, 400);
    }
    const result = await changeOrganization(session.user.id, {
      kind: "role",
      tenantId: id.toLowerCase(),
      userId,
      roleId: input.roleId as string | null,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      default:
        console.error("Unexpected member role update result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Member role update failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id, userId } = await context.params;
    if (!uuidPattern.test(id) || typeof userId !== "string" || !userId) {
      return response({ status: "invalid" }, 400);
    }
    const result = await changeOrganization(session.user.id, {
      kind: "remove",
      tenantId: id.toLowerCase(),
      userId,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      default:
        console.error("Unexpected member removal result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Member removal failed:", error);
    return response({ status: "error" }, 500);
  }
}
