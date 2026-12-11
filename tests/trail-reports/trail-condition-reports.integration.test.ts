import { beforeAll, describe, expect, test } from "vitest";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import { createTrailConditionReport, getTrailConditionReportData } from "@/src/services/trail-reports/trail-condition-reports";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail condition report services", () => {
  const fixture = optionIntegrationFixture("condition");
  let trailId: string;
  let statusId: string;

  beforeAll(async () => {
    const db = fixture.db;
    const [trailName] = await db`insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Trail') returning id`;
    const [trail] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${trailName.id}, 'easy', true, false, false) returning id`;
    const [status] = await db`with name as (
      insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Open') returning id
    ) insert into trail_statuses (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    trailId = trail.id;
    statusId = status.id;
  });

  test("enforces membership and create permission while preserving report history", async () => {
    expect(await createTrailConditionReport("outsider", fixture.tenantId, [trailId], statusId, "keep", []))
      .toEqual({ status: "forbidden" });
    expect(await createTrailConditionReport("member", fixture.tenantId, [trailId], statusId, "keep", []))
      .toEqual({ status: "forbidden" });
    expect((await getTrailConditionReportData("outsider", fixture.tenantId, trailId)).accessDenied).toBe(true);

    expect(await createTrailConditionReport("owner", fixture.tenantId, [trailId], null, "keep", []))
      .toEqual({ status: "missingStatus" });
    expect(await createTrailConditionReport("owner", fixture.tenantId, [trailId], statusId, "keep", []))
      .toEqual({ status: "success", count: 1 });
    expect(await createTrailConditionReport("owner", fixture.tenantId, [trailId], null, "keep", []))
      .toEqual({ status: "success", count: 1 });

    const history = await getTrailConditionReportData("member", fixture.tenantId, trailId);
    expect(history.accessDenied).toBeUndefined();
    expect(history.selectedTrail?.id).toBe(trailId);
    expect(history.canCreate).toBe(false);
    expect(history.reports).toHaveLength(2);
    expect(history.reports.map((report) => report.statusId)).toEqual([statusId, statusId]);
    expect(history.reports[0].id).not.toBe(history.reports[1].id);
  });
});
