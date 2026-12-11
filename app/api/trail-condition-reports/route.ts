import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import {
  createTrailConditionReport,
  getTrailConditionReportData,
} from "@/src/services/trail-reports/trail-condition-reports";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);

    const params = new URL(request.url).searchParams;
    const tenantId = params.get("tenantId");
    const trailId = params.get("trailId");
    if (!tenantId || !trailId || !uuidPattern.test(tenantId) || !uuidPattern.test(trailId)) {
      return response({ status: "invalid" }, 400);
    }

    const data = await getTrailConditionReportData(session.user.id, tenantId.toLowerCase(), trailId.toLowerCase());
    if (data.accessDenied) return response({ status: "forbidden" }, 403);
    if (data.invalidSelection) return response({ status: "notFound" }, 404);
    return response({ trail: data.selectedTrail, reports: data.reports }, 200);
  } catch (error) {
    console.error("Trail condition report lookup failed:", error);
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
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response({ status: "invalid" }, 400);
    }
    const input = body as Record<string, unknown>;
    const { tenantId, trailIds, statusId, conditionOperation, conditionIds } = input;
    if (
      typeof tenantId !== "string" ||
      !Array.isArray(trailIds) || !trailIds.every((id) => typeof id === "string") ||
      (statusId !== null && typeof statusId !== "string") ||
      (conditionOperation !== "keep" && conditionOperation !== "add" &&
        conditionOperation !== "remove" && conditionOperation !== "replace") ||
      !Array.isArray(conditionIds) || !conditionIds.every((id) => typeof id === "string")
    ) {
      return response({ status: "invalid" }, 400);
    }

    const normalizedTrailIds = trailIds.map((id) => id.toLowerCase());
    const result = await createTrailConditionReport(
      session.user.id,
      tenantId.toLowerCase(),
      normalizedTrailIds,
      statusId?.toLowerCase() || null,
      conditionOperation,
      conditionIds.map((id) => id.toLowerCase()),
    );
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        for (const trailId of normalizedTrailIds) revalidatePath(`/trails/${trailId}`);
        return response(result, 201);
      case "forbidden":
        return response(result, 403);
      case "conflict":
      case "missingStatus":
        return response(result, 409);
      case "invalid":
        return response(result, 400);
      default:
        console.error("Unexpected trail condition report creation result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Trail condition report creation failed:", error);
    return response({ status: "error" }, 500);
  }
}
