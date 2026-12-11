import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { changeOrganization } from "@/src/services/organizations";

type RouteContext = { params: Promise<{ id: string; invitationId: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id, invitationId } = await context.params;
    if (!uuidPattern.test(id) || !uuidPattern.test(invitationId)) return response({ status: "invalid" }, 400);
    const result = await changeOrganization(session.user.id, {
      kind: "copyInvitation",
      tenantId: id.toLowerCase(),
      invitationId: invitationId.toLowerCase(),
    });
    switch (result.status) {
      case "success":
        return response(result, 200);
      case "invalidInvitation":
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      default:
        console.error("Unexpected invitation copy result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Invitation copy failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id, invitationId } = await context.params;
    if (!uuidPattern.test(id) || !uuidPattern.test(invitationId)) return response({ status: "invalid" }, 400);
    const result = await changeOrganization(session.user.id, {
      kind: "revokeInvitation",
      tenantId: id.toLowerCase(),
      invitationId: invitationId.toLowerCase(),
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 200);
      case "invalidInvitation":
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      default:
        console.error("Unexpected invitation revoke result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Invitation revoke failed:", error);
    return response({ status: "error" }, 500);
  }
}
