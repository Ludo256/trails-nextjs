import { beforeAll, describe, expect, test } from "vitest";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import { createTrailConditionUpdate, getPublicTrailConditionUpdate, getTrailConditionUpdateData } from "@/src/services/trails/trail-condition-updates";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail condition report services", () => {
  const fixture = optionIntegrationFixture("condition");
  let trailId: string;
  let statusId: string;
  let tagId: string;

  beforeAll(async () => {
    const db = fixture.db;
    await db`update roles set trails_read = true, trail_condition_updates_read = true,
      trail_statuses_read = true, trail_condition_tags_read = true where id = ${fixture.customRoleId}`;
    const [trailName] = await db`insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Trail') returning id`;
    const [trail] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${trailName.id}, 'easy', true, false, true) returning id`;
    const [status] = await db`with name as (
      insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Open') returning id
    ) insert into trail_statuses (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    trailId = trail.id;
    statusId = status.id;
    const [tag] = await db`with name as (
      insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Muddy') returning id
    ) insert into trail_condition_tags (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    tagId = tag.id;
  });

  test("enforces membership and create permission while preserving report history", async () => {
    expect(await createTrailConditionUpdate("outsider", fixture.tenantId, [trailId], statusId, "keep", []))
      .toEqual({ status: "forbidden" });
    expect(await createTrailConditionUpdate("member", fixture.tenantId, [trailId], statusId, "keep", []))
      .toEqual({ status: "forbidden" });
    expect((await getTrailConditionUpdateData("outsider", fixture.tenantId, trailId)).accessDenied).toBe(true);

    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], null, "keep", []))
      .toEqual({ status: "missingStatus" });
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], statusId, "keep", []))
      .toEqual({ status: "success", count: 1 });
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], null, "keep", []))
      .toEqual({ status: "success", count: 1 });

    const history = await getTrailConditionUpdateData("member", fixture.tenantId, trailId);
    expect(history.accessDenied).toBeUndefined();
    expect(history.selectedTrail?.id).toBe(trailId);
    expect(history.canCreate).toBe(false);
    expect(history.updates).toHaveLength(2);
    expect(history.updates.map((report) => report.statusId)).toEqual([statusId, statusId]);
    expect(history.updates[0].id).not.toBe(history.updates[1].id);
  });

  test("persists condition tags, exposes the current update publicly, and audits tag rows", async () => {
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], statusId, "add", [tagId]))
      .toEqual({ status: "success", count: 1 });
    const history = await getTrailConditionUpdateData("member", fixture.tenantId, trailId);
    expect(history.updates[0].conditionTags).toEqual([{ id: tagId, en: "Muddy", fr: null }]);
    expect((await getPublicTrailConditionUpdate(trailId))?.conditionTags).toEqual([{ en: "Muddy", fr: null }]);
    const events = await fixture.db`select entity_type, entity_id from data_audit_events
      where entity_type in ('trail_condition_updates', 'trail_condition_update_tags', 'scheduled_action_tags')`;
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ entity_type: "trail_condition_updates", entity_id: history.updates[0].id }),
      expect.objectContaining({ entity_type: "trail_condition_update_tags", entity_id: `${fixture.tenantId}:${history.updates[0].id}:${tagId}` }),
      expect.objectContaining({ entity_type: "scheduled_action_tags" }),
    ]));
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], null, "remove", [tagId]))
      .toEqual({ status: "success", count: 1 });
    expect((await getPublicTrailConditionUpdate(trailId))?.conditionTags).toEqual([]);
  });
});
