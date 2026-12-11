import { beforeAll, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import {
  createTrailReport, getPublicReportPermissions, listTrailReports,
  setPublicReportPermissions, setTrailReportUnreliable,
} from "@/src/services/trails/trail-reports";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail observations", () => {
  const fixture = optionIntegrationFixture("condition");
  let trailId: string;
  const observedAt = "2026-01-01T10:00:00.000Z";

  beforeAll(async () => {
    const [name] = await fixture.db`insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Private archived trail') returning id`;
    const [trail] = await fixture.db`insert into trails
      (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public, archived_at)
      values (${fixture.tenantId}, ${name.id}, 'easy', false, false, false, now()) returning id`;
    trailId = trail.id;
  });

  test("validates text, timestamps, tenant and trail before publication", async () => {
    for (const [text, time] of [
      [" ", observedAt], ["x".repeat(10001), observedAt], ["ok", "2026-01-01T10:00:00+00:00"],
      ["ok", "2026-02-30T10:00:00Z"], ["ok", "2999-01-01T00:00:00Z"],
      ["ok", "2026-01-01T10:00:00.1234Z"], ["\0", observedAt],
    ]) {
      expect(await createTrailReport(null, fixture.tenantId, trailId, text, time)).toEqual({ status: "invalid" });
    }
    expect(await createTrailReport(null, fixture.tenantId, randomUUID(), "ok", observedAt))
      .toEqual({ status: "notFound" });
  });

  test("accepts exactly 10,000 Unicode characters and rejects one more", async () => {
    const text = "😀".repeat(10000);
    expect(await createTrailReport("owner", fixture.tenantId, trailId, text, "2026-01-01T10:00:00Z"))
      .toMatchObject({ status: "success" });
    expect(await createTrailReport("owner", fixture.tenantId, trailId, `${text}😀`, observedAt))
      .toEqual({ status: "invalid" });
  });

  test("supports anonymous and signed-in public reports, private trails, access changes and reliability", async () => {
    expect(await getPublicReportPermissions("owner", fixture.tenantId))
      .toEqual({ status: "success", permissions: { create: true, read: false } });
    expect(await listTrailReports(null, fixture.tenantId, trailId)).toEqual({ status: "forbidden" });
    expect(await listTrailReports("member", fixture.tenantId, trailId)).toEqual({ status: "forbidden" });
    const anonymous = await createTrailReport(null, fixture.tenantId, trailId, "  Muddy  ", observedAt);
    const outsider = await createTrailReport("outsider", fixture.tenantId, trailId, "Tree down", observedAt);
    expect(anonymous.status).toBe("success");
    expect(outsider.status).toBe("success");
    if (anonymous.status !== "success" || outsider.status !== "success") throw new Error("Report creation failed.");
    expect(await setTrailReportUnreliable("outsider", fixture.tenantId, outsider.id, true)).toEqual({ status: "forbidden" });
    expect(await setTrailReportUnreliable("owner", fixture.tenantId, outsider.id, true)).toEqual({ status: "success" });
    const staff = await listTrailReports("owner", fixture.tenantId, trailId);
    expect(staff.status).toBe("success");
    if (staff.status !== "success") throw new Error("Staff report lookup failed.");
    expect(staff.reports).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: anonymous.id, text: "Muddy", authorId: null }),
      expect.objectContaining({ id: outsider.id, authorId: "outsider", unreliable: true }),
    ]));
    expect(await setPublicReportPermissions("owner", fixture.tenantId, { create: true, read: true })).toEqual({ status: "success" });
    const publicly = await listTrailReports("outsider", fixture.tenantId, trailId);
    expect(publicly.status).toBe("success");
    if (publicly.status !== "success") throw new Error("Public report lookup failed.");
    expect(publicly.reports.find((report) => report.id === outsider.id)).toMatchObject({ authorId: null, unreliable: true });
    expect(await setTrailReportUnreliable("owner", fixture.tenantId, outsider.id, false)).toEqual({ status: "success" });
    expect(await setPublicReportPermissions("owner", fixture.tenantId, { create: false, read: false })).toEqual({ status: "success" });
    expect(await createTrailReport(null, fixture.tenantId, trailId, "No access", observedAt)).toEqual({ status: "forbidden" });
    expect(await createTrailReport("owner", fixture.tenantId, trailId, "Staff", observedAt)).toMatchObject({ status: "success" });
    const events = await fixture.db`select entity_type, entity_id, operation from data_audit_events
      where entity_id = ${outsider.id} and entity_type = 'trail_reports' order by id`;
    expect(events.map((event) => event.operation)).toEqual(["create", "update", "update"]);
    const permissionEvents = await fixture.db`select operation from data_audit_events
      where entity_id = ${fixture.tenantId} and entity_type = 'trail_report_public_permissions' order by id`;
    expect(permissionEvents.map((event) => event.operation)).toEqual(["create", "update", "update"]);
  });

  test("enforces public permission delegation and immutable observations", async () => {
    await fixture.db`update roles set public_permissions_manage = true where id = ${fixture.customRoleId}`;
    expect(await setPublicReportPermissions("member", fixture.tenantId, { create: true, read: false }))
      .toEqual({ status: "forbidden" });
    await fixture.db`update roles set trail_reports_create = true where id = ${fixture.customRoleId}`;
    expect(await setPublicReportPermissions("member", fixture.tenantId, { create: true, read: false }))
      .toEqual({ status: "success" });
    const [report] = await fixture.db`select id from trail_reports where tenant_id = ${fixture.tenantId} limit 1`;
    await expect(fixture.db`update trail_reports set text = 'Altered' where id = ${report.id}`)
      .rejects.toMatchObject({ code: "23514" });
  });

  test("member create and read permissions remain independent when public access is disabled", async () => {
    expect(await setPublicReportPermissions("owner", fixture.tenantId, { create: false, read: false })).toEqual({ status: "success" });
    await fixture.db`update roles set trail_reports_create = false, trail_reports_read = true
      where id = ${fixture.customRoleId}`;
    expect((await listTrailReports("member", fixture.tenantId, trailId)).status).toBe("success");
    expect(await createTrailReport("member", fixture.tenantId, trailId, "No permission", observedAt)).toEqual({ status: "forbidden" });
    await fixture.db`update roles set trail_reports_create = true, trail_reports_read = false
      where id = ${fixture.customRoleId}`;
    expect(await listTrailReports("member", fixture.tenantId, trailId)).toEqual({ status: "forbidden" });
    expect((await createTrailReport("member", fixture.tenantId, trailId, "Allowed", observedAt)).status).toBe("success");
  });
});
