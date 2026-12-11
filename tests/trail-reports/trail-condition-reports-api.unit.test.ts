import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  createTrailConditionReport: vi.fn(),
  getTrailConditionReportData: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/src/lib/auth-guard", () => ({ getSession: mocks.getSession }));
vi.mock("@/src/services/trail-reports/trail-condition-reports", () => ({
  createTrailConditionReport: mocks.createTrailConditionReport,
  getTrailConditionReportData: mocks.getTrailConditionReportData,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { GET, POST } from "@/app/api/trail-condition-reports/route";

const tenantId = "9eb1a2b1-65a0-45da-a2f1-72a586d07016";
const trailId = "2429c621-3973-4f20-bc49-d09d6135682a";
const statusId = "bd003622-93da-4eb6-84e8-bfa079874082";
const input = { tenantId, trailIds: [trailId], statusId, conditionOperation: "keep", conditionIds: [] };
const getRequest = (query = `tenantId=${tenantId}&trailId=${trailId}`) =>
  new Request(`http://localhost/api/trail-condition-reports?${query}`);
const postRequest = (body: unknown, contentType = "application/json") =>
  new Request("http://localhost/api/trail-condition-reports", {
    method: "POST",
    headers: { "content-type": contentType },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "actor" } });
});

describe("trail condition reports API", () => {
  test("requires authentication on both methods before accessing services", async () => {
    mocks.getSession.mockResolvedValue(null);
    for (const result of [await GET(getRequest()), await POST(postRequest(input))]) {
      expect(result.status).toBe(401);
      expect(await result.json()).toEqual({ status: "unauthenticated" });
      expect(result.headers.get("cache-control")).toBe("no-store");
    }
    expect(mocks.getTrailConditionReportData).not.toHaveBeenCalled();
    expect(mocks.createTrailConditionReport).not.toHaveBeenCalled();
  });

  test("returns the selected trail and report history for a member", async () => {
    const trail = { id: trailId };
    const reports = [{ id: "report", effectiveAt: new Date("2026-01-01T00:00:00Z") }];
    mocks.getTrailConditionReportData.mockResolvedValue({ selectedTrail: trail, reports });
    const result = await GET(getRequest(`tenantId=${tenantId.toUpperCase()}&trailId=${trailId.toUpperCase()}`));
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      trail, reports: [{ id: "report", effectiveAt: "2026-01-01T00:00:00.000Z" }],
    });
    expect(mocks.getTrailConditionReportData).toHaveBeenCalledWith("actor", tenantId, trailId);
  });

  test("rejects malformed, unauthorized, and unavailable reads", async () => {
    expect((await GET(getRequest("tenantId=bad"))).status).toBe(400);
    expect(mocks.getTrailConditionReportData).not.toHaveBeenCalled();
    mocks.getTrailConditionReportData.mockResolvedValueOnce({ accessDenied: true });
    expect((await GET(getRequest())).status).toBe(403);
    mocks.getTrailConditionReportData.mockResolvedValueOnce({ invalidSelection: true });
    expect((await GET(getRequest())).status).toBe(404);
  });

  test("validates the JSON content type, body and input shapes", async () => {
    expect((await POST(postRequest(input, "text/plain"))).status).toBe(415);
    const malformed = new Request("http://localhost/api/trail-condition-reports", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{",
    });
    expect((await POST(malformed)).status).toBe(400);
    for (const value of [null, [], {}, { ...input, trailIds: [3] }, { ...input, statusId: 3 },
      { ...input, conditionOperation: "unknown" }, { ...input, conditionIds: [null] }]) {
      expect((await POST(postRequest(value))).status).toBe(400);
    }
    expect(mocks.createTrailConditionReport).not.toHaveBeenCalled();
  });

  test("creates reports with normalized IDs and revalidates the affected pages", async () => {
    mocks.createTrailConditionReport.mockResolvedValue({ status: "success", count: 1 });
    const result = await POST(postRequest({
      ...input, tenantId: tenantId.toUpperCase(), trailIds: [trailId.toUpperCase()], statusId: statusId.toUpperCase(),
    }, "application/json; charset=utf-8"));
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ status: "success", count: 1 });
    expect(mocks.createTrailConditionReport).toHaveBeenCalledWith("actor", tenantId, [trailId], statusId, "keep", []);
    expect(mocks.revalidatePath.mock.calls).toEqual([["/dashboard"], [`/trails/${trailId}`]]);
  });

  test.each([
    ["invalid", 400], ["forbidden", 403], ["conflict", 409], ["missingStatus", 409],
  ])("maps service result %s to HTTP %i", async (status, code) => {
    mocks.createTrailConditionReport.mockResolvedValue({ status });
    const result = await POST(postRequest({ ...input, statusId: null }));
    expect(result.status).toBe(code);
    expect(await result.json()).toEqual({ status });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("logs unexpected service failures without exposing details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.getTrailConditionReportData.mockRejectedValue(new Error("database details"));
      mocks.createTrailConditionReport.mockRejectedValue(new Error("database details"));
      for (const result of [await GET(getRequest()), await POST(postRequest(input))]) {
        expect(result.status).toBe(500);
        expect(await result.json()).toEqual({ status: "error" });
      }
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });
});
