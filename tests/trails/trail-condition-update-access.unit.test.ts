import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("@/src/db", () => ({ getDb: mocks.getDb }));

import { getTrailConditionUpdateData } from "@/src/services/trails/trail-condition-updates";

const tenantId = "9eb1a2b1-65a0-45da-a2f1-72a586d07016";
const trailId = "2429c621-3973-4f20-bc49-d09d6135682a";

describe("trail condition report history access", () => {
  test("denies non-members before querying trail or report data", async () => {
    const execute = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    mocks.getDb.mockReturnValue({ transaction: (run: (tx: { execute: typeof execute }) => unknown) => run({ execute }) });
    const result = await getTrailConditionUpdateData("outsider", tenantId, trailId);
    expect(result.accessDenied).toBe(true);
    expect(result.updates).toEqual([]);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  test("members can read the selected trail's report history", async () => {
    const trail = { id: trailId, parentId: null, en: "Trail", fr: null, isPublic: false };
    const report = { id: "report" };
    const execute = vi.fn()
      .mockResolvedValueOnce([]).mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([{ allowed: true }]).mockResolvedValueOnce([trail])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ allowed: false }]).mockResolvedValueOnce([report]);
    mocks.getDb.mockReturnValue({ transaction: (run: (tx: { execute: typeof execute }) => unknown) => run({ execute }) });
    const result = await getTrailConditionUpdateData("member", tenantId, trailId);
    expect(result.accessDenied).toBeUndefined();
    expect(result.selectedTrail).toEqual(trail);
    expect(result.updates).toEqual([report]);
    expect(result.canCreate).toBe(false);
  });
});
