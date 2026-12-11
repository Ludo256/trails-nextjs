import { getSession } from "@/src/lib/auth-guard";
import { createTrailReport, listTrailReports } from "@/src/services/trails/trail-reports";

const headers = { "Cache-Control": "no-store" };
const response = (body: object, status: number) => Response.json(body, { status, headers });

export async function GET(request: Request) {
  try {
    const session = await getSession();
    const params = new URL(request.url).searchParams;
    const tenantId = params.get("tenantId");
    const trailId = params.get("trailId");
    if (!tenantId || !trailId) return response({ status: "invalid" }, 400);
    const result = await listTrailReports(session?.user.id ?? null, tenantId.toLowerCase(), trailId.toLowerCase());
    switch (result.status) {
      case "success": return response({ reports: result.reports }, 200);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "notFound": return response(result, 404);
    }
  } catch (error) {
    console.error("Trail report lookup failed:", error);
    return response({ status: "error" }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getSession();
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
    if (typeof input.tenantId !== "string" || typeof input.trailId !== "string" ||
        typeof input.text !== "string" || typeof input.observedAt !== "string") {
      return response({ status: "invalid" }, 400);
    }
    const result = await createTrailReport(session?.user.id ?? null, input.tenantId.toLowerCase(),
      input.trailId.toLowerCase(), input.text, input.observedAt);
    switch (result.status) {
      case "success": return response(result, 201);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "notFound": return response(result, 404);
    }
  } catch (error) {
    console.error("Trail report creation failed:", error);
    return response({ status: "error" }, 500);
  }
}
