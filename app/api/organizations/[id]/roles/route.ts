import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { isPermission, permissionKeys, type Permissions } from "@/src/lib/role-permissions";
import { changeCustomRole } from "@/src/services/roles";

type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function POST(request: Request, context: RouteContext) {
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
    if (typeof input.en !== "string" || typeof input.fr !== "string" ||
        !Array.isArray(input.permissions) || !input.permissions.every((permission) => typeof permission === "string" && isPermission(permission))) {
      return response({ status: "invalid" }, 400);
    }
    const chosenPermissions = input.permissions as string[];
    const permissions = Object.fromEntries(permissionKeys.map((key) => [key, chosenPermissions.includes(key)])) as Permissions;
    const result = await changeCustomRole(session.user.id, {
      kind: "save",
      tenantId: id.toLowerCase(),
      id: null,
      en: input.en,
      fr: input.fr,
      permissions,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 201);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "conflict": return response(result, 409);
      default:
        console.error("Unexpected role creation result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Role creation failed:", error);
    return response({ status: "error" }, 500);
  }
}
