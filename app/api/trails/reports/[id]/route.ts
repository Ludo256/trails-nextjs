import { getSession } from "@/src/lib/auth-guard";
import { setTrailReportUnreliable } from "@/src/services/trails/trail-reports";

const headers = { "Cache-Control": "no-store" };
const response = (body: object, status: number) => Response.json(body, { status, headers });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
      return response({ status: "unsupportedMediaType" }, 415);
    }
    let body: unknown;
    try { body = await request.json(); } catch (error) {
      if (error instanceof SyntaxError) return response({ status: "invalid" }, 400);
      throw error;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return response({ status: "invalid" }, 400);
    const input = body as Record<string, unknown>;
    if (typeof input.tenantId !== "string" || typeof input.unreliable !== "boolean") {
      return response({ status: "invalid" }, 400);
    }
    const { id } = await context.params;
    const result = await setTrailReportUnreliable(session.user.id, input.tenantId.toLowerCase(), id.toLowerCase(), input.unreliable);
    switch (result.status) {
      case "success": return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "notFound": return response(result, 404);
    }
  } catch (error) {
    console.error("Trail report reliability update failed:", error);
    return response({ status: "error" }, 500);
  }
}
