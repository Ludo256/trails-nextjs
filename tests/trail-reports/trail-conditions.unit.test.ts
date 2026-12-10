import { describe, expect, test, vi } from "vitest";
import { getMocks } from "./helpers/option-action-mocks";
import { setupOptionUnit } from "./helpers/trail-options.unit";
import { updateReportOption } from "@/app/actions/organizations";
import { changeReportOption } from "@/src/services/trail-reports/report-options";

const tenantId = "9eb1a2b1-65a0-45da-a2f1-72a586d07016";
const optionId = "2429c621-3973-4f20-bc49-d09d6135682a";
const type = "condition" as const;
const mocks = getMocks();

describe("condition validation", () => {
  setupOptionUnit();

  test("rejects malformed tenant and option identifiers without accessing the database", async () => {
    const save = { operation: "save", tenantId, type, id: null, en: "Open", fr: "Ouvert" } as const;
    expect(await changeReportOption("owner", { ...save, tenantId: "bad" })).toEqual({ status: "invalid" });
    expect(await changeReportOption("owner", { ...save, id: "bad" })).toEqual({ status: "invalid" });
    expect(await changeReportOption("owner", { operation: "delete", tenantId, type, id: "bad" }))
      .toEqual({ status: "invalid" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  test("rejects names over 120 characters after trimming, and accepts the boundary for authorization", async () => {
    const save = { operation: "save", tenantId, type, id: optionId, en: "x", fr: "y" } as const;
    expect(await changeReportOption("owner", { ...save, en: "x".repeat(121) })).toEqual({ status: "invalid" });
    expect(await changeReportOption("owner", { ...save, fr: "y".repeat(121) })).toEqual({ status: "invalid" });
    expect(mocks.getDb).not.toHaveBeenCalled();

    const execute = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ allowed: false }]);
    mocks.getDb.mockReturnValue({ transaction: (run: (tx: { execute: typeof execute }) => unknown) => run({ execute }) });
    expect(await changeReportOption("owner", { ...save, en: ` ${"x".repeat(120)} ` }))
      .toEqual({ status: "forbidden" });
    expect(execute).toHaveBeenCalledTimes(3);
  });

  test("the Server Action rejects malformed forms before calling the service", async () => {
    const form = new FormData();
    form.set("tenantId", tenantId);
    form.set("optionType", type);
    form.set("kind", "reportOptionSave");
    form.set("en", "Open");
    expect(await updateReportOption({ status: "idle" }, form)).toEqual({ status: "invalid" });
    form.set("fr", "Ouvert");
    form.set("optionType", "unknown");
    expect(await updateReportOption({ status: "idle" }, form)).toEqual({ status: "invalid" });
    form.set("optionType", type);
    form.set("kind", "reportOptionDelete");
    expect(await updateReportOption({ status: "idle" }, form)).toEqual({ status: "invalid" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
