import { getSession } from "@/src/lib/auth-guard";
import { getPublicReportPermissions, setPublicReportPermissions } from "@/src/services/trails/trail-reports";

const headers = { "Cache-Control": "no-store" };
const response = (body: object, status: number) => Response.json(body, { status, headers });
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const { id } = await context.params;
    const result = await getPublicReportPermissions(session.user.id, id.toLowerCase());
    switch (result.status) {
      case "success": return response({ permissions: result.permissions }, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "notFound": return response(result, 404);
    }
  } catch (error) {
    console.error("Public trail report permissions lookup failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function PUT(request: Request, context: Context) {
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
    if (typeof input.create !== "boolean" || typeof input.read !== "boolean") return response({ status: "invalid" }, 400);
    const { id } = await context.params;
    const result = await setPublicReportPermissions(session.user.id, id.toLowerCase(), { create: input.create, read: input.read });
    switch (result.status) {
      case "success": return response(result, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "notFound": return response(result, 404);
    }
  } catch (error) {
    console.error("Public trail report permissions update failed:", error);
    return response({ status: "error" }, 500);
  }
}
