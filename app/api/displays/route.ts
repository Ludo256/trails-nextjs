import { revalidatePath } from "next/cache";
import { getSession } from "@/src/lib/auth-guard";
import { changeDisplay, displayFields, getDisplays } from "@/src/services/displays/displays";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

function response(body: object, status: number) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request) {
  try {
    const session = await getSession();
    if (!session) return response({ status: "unauthenticated" }, 401);
    const tenantId = new URL(request.url).searchParams.get("tenantId");
    if (!tenantId || !uuidPattern.test(tenantId)) return response({ status: "invalid" }, 400);
    const result = await getDisplays(session.user.id, tenantId.toLowerCase());
    if (result.status === "forbidden") return response(result, 403);
    return response({ displays: result.displays }, 200);
  } catch (error) {
    console.error("Display lookup failed:", error);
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
    if (!body || typeof body !== "object" || Array.isArray(body)) return response({ status: "invalid" }, 400);
    const input = body as Record<string, unknown>;
    if (typeof input.tenantId !== "string" || !uuidPattern.test(input.tenantId) ||
        typeof input.en !== "string" || typeof input.fr !== "string" || typeof input.isPublic !== "boolean" ||
        !Array.isArray(input.trailIds) || !input.trailIds.every((id) => typeof id === "string" && uuidPattern.test(id))) {
      return response({ status: "invalid" }, 400);
    }
    if (displayFields.some((field) => typeof input[field] !== "boolean")) return response({ status: "invalid" }, 400);
    const flags = Object.fromEntries(displayFields.map((field) => [field, input[field] as boolean])) as Record<(typeof displayFields)[number], boolean>;
    const result = await changeDisplay(session.user.id, {
      kind: "save", tenantId: input.tenantId.toLowerCase(), id: null,
      en: input.en, fr: input.fr, trailIds: input.trailIds as string[], isPublic: input.isPublic, ...flags,
    });
    switch (result.status) {
      case "success":
        revalidatePath("/dashboard");
        return response(result, 201);
      case "invalid": return response(result, 400);
      case "forbidden": return response(result, 403);
      case "conflict": return response(result, 409);
      default:
        console.error("Unexpected display creation result:", result);
        return response({ status: "error" }, 500);
    }
  } catch (error) {
    console.error("Display creation failed:", error);
    return response({ status: "error" }, 500);
  }
}
