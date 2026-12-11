import { beforeAll, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { getMocks } from "./helpers/option-action-mocks";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import { createTrailConditionUpdate as publishAction } from "@/app/actions/trails/condition-updates";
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

  test("bulk updates retain each trail's own snapshot, replace and clear tags, and preserve history", async () => {
    const [name] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Second') returning id`;
    const [second] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${name.id}, 'easy', false, false, false) returning id`;
    const [otherStatus] = await fixture.db`with name as (insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Closed') returning id)
      insert into trail_statuses (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    const [otherTag] = await fixture.db`with name as (insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Snow') returning id)
      insert into trail_condition_tags (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], statusId, "replace", [tagId]))
      .toEqual({ status: "success", count: 1 });
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [second.id], otherStatus.id, "replace", [otherTag.id]))
      .toEqual({ status: "success", count: 1 });
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId, second.id], null, "add", [tagId]))
      .toEqual({ status: "success", count: 2 });
    const firstHistory = await getTrailConditionUpdateData("owner", fixture.tenantId, trailId);
    const secondHistory = await getTrailConditionUpdateData("owner", fixture.tenantId, second.id);
    expect(firstHistory.updates[0]).toMatchObject({ statusId, conditionTags: [{ id: tagId }] });
    expect(secondHistory.updates[0].statusId).toBe(otherStatus.id);
    expect(secondHistory.updates[0].conditionTags.map((tag) => tag.id).sort()).toEqual([tagId, otherTag.id].sort());
    expect(secondHistory.updates[1].conditionTags.map((tag) => tag.id)).toEqual([otherTag.id]);
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId, second.id], null, "replace", [otherTag.id]))
      .toEqual({ status: "success", count: 2 });
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId, second.id], null, "replace", []))
      .toEqual({ status: "success", count: 2 });
    for (const id of [trailId, second.id]) {
      const { updates } = await getTrailConditionUpdateData("owner", fixture.tenantId, id);
      expect(updates[0].conditionTags).toEqual([]);
      expect(updates[1].conditionTags.map((tag) => tag.id)).toEqual([otherTag.id]);
      expect(updates[0].effectiveAt.getTime()).toBeGreaterThanOrEqual(updates[1].effectiveAt.getTime());
    }
    expect(await getPublicTrailConditionUpdate(second.id)).toBeNull();
    await fixture.db`update trails set is_public = true where id = ${second.id}`;
    expect((await getPublicTrailConditionUpdate(second.id))?.conditionTags).toEqual([]);
    await fixture.db`update trails set archived_at = now() where id = ${second.id}`;
    expect(await getPublicTrailConditionUpdate(second.id)).toBeNull();
    expect((await getTrailConditionUpdateData("owner", fixture.tenantId, second.id)).invalidSelection).toBe(true);
  });

  test("rejects malformed, foreign, archived and incomplete bulk selections without publishing any rows", async () => {
    const [name] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Uninitialized') returning id`;
    const [uninitialized] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${name.id}, 'easy', false, false, false) returning id`;
    const [foreignName] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.otherTenantId}, 'Foreign') returning id`;
    const [foreignTrail] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.otherTenantId}, ${foreignName.id}, 'easy', false, false, false) returning id`;
    const [foreignStatusName] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.otherTenantId}, 'Foreign status') returning id`;
    const [foreignStatus] = await fixture.db`insert into trail_statuses (tenant_id, name_id) values (${fixture.otherTenantId}, ${foreignStatusName.id}) returning id`;
    const [foreignTagName] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.otherTenantId}, 'Foreign tag') returning id`;
    const [foreignTag] = await fixture.db`insert into trail_condition_tags (tenant_id, name_id) values (${fixture.otherTenantId}, ${foreignTagName.id}) returning id`;
    const [archivedName] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Archived') returning id`;
    const [archived] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public, archived_at)
      values (${fixture.tenantId}, ${archivedName.id}, 'easy', false, false, false, now()) returning id`;
    const before = await fixture.db`select id from trail_condition_updates where tenant_id = ${fixture.tenantId}`;
    const actionBefore = await fixture.db`select id from scheduled_actions where tenant_id = ${fixture.tenantId}`;
    for (const ids of [[trailId, foreignTrail.id], [trailId, archived.id], [trailId, randomUUID()]]) {
      expect(await createTrailConditionUpdate("owner", fixture.tenantId, ids, statusId, "keep", [])).toEqual({ status: "conflict" });
    }
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId, uninitialized.id], null, "keep", []))
      .toEqual({ status: "missingStatus" });
    for (const [ids, status, operation, tags] of [
      [[trailId, trailId], statusId, "keep", []],
      [[trailId], statusId, "add", [tagId, tagId]],
      [[], statusId, "keep", []],
      [[trailId], statusId, "keep", [tagId]],
      [[trailId], statusId, "remove", []],
      [[trailId], foreignStatus.id, "keep", []],
      [[trailId], statusId, "add", [foreignTag.id]],
    ] as const) {
      expect(await createTrailConditionUpdate("owner", fixture.tenantId, [...ids], status, operation, [...tags]))
        .toEqual({ status: "invalid" });
    }
    expect(await fixture.db`select id from trail_condition_updates where tenant_id = ${fixture.tenantId}`).toHaveLength(before.length);
    expect(await fixture.db`select id from scheduled_actions where tenant_id = ${fixture.tenantId}`).toHaveLength(actionBefore.length);
  });

  test("rolls back all rows for every trail when a later insert fails", async () => {
    const [name] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Rollback') returning id`;
    const [second] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${name.id}, 'easy', false, false, false) returning id`;
    const countRows = async () => {
      const [counts] = await fixture.db`select
        (select count(*)::int from scheduled_actions where tenant_id = ${fixture.tenantId}) as actions,
        (select count(*)::int from trail_condition_updates where tenant_id = ${fixture.tenantId}) as updates,
        (select count(*)::int from scheduled_action_tags where tenant_id = ${fixture.tenantId}) as action_tags,
        (select count(*)::int from trail_condition_update_tags where tenant_id = ${fixture.tenantId}) as update_tags`;
      return counts;
    };
    const before = await countRows();
    await fixture.db`create function test_reject_update_tags() returns trigger language plpgsql as $$
      begin raise exception 'test publication rollback'; end $$`;
    await fixture.db`create trigger test_reject_update_tags before insert on trail_condition_update_tags
      for each row execute function test_reject_update_tags()`;
    try {
      await expect(createTrailConditionUpdate("owner", fixture.tenantId, [trailId, second.id], statusId, "add", [tagId]))
        .rejects.toThrow();
      expect(await countRows()).toEqual(before);
    } finally {
      await fixture.db`drop trigger test_reject_update_tags on trail_condition_update_tags`;
      await fixture.db`drop function test_reject_update_tags()`;
    }
  });

  test("orders equal effective timestamps by action sequence", async () => {
    const [name] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Ordering') returning id`;
    const [trail] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${name.id}, 'easy', false, false, true) returning id`;
    const [status] = await fixture.db`with name as (insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Later') returning id)
      insert into trail_statuses (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    for (const id of [statusId, status.id]) {
      const [action] = await fixture.db`insert into scheduled_actions
        (tenant_id, trail_id, status_id, author_id, effective_at, applied_at)
        values (${fixture.tenantId}, ${trail.id}, ${id}, 'owner', '2020-01-01T00:00:00Z', now()) returning id`;
      await fixture.db`insert into trail_condition_updates (tenant_id, trail_id, action_id, status_id, author_id, effective_at)
        values (${fixture.tenantId}, ${trail.id}, ${action.id}, ${id}, 'owner', '2020-01-01T00:00:00Z')`;
    }
    const history = await getTrailConditionUpdateData("owner", fixture.tenantId, trail.id);
    expect(history.updates.map((update) => update.statusId)).toEqual([status.id, statusId]);
    expect((await getPublicTrailConditionUpdate(trail.id))?.statusEn).toBe("Later");
  });

  test("read dependencies and create authorization are enforced independently", async () => {
    const db = fixture.db;
    for (const permission of ["trails_read", "trail_condition_updates_read", "trail_statuses_read", "trail_condition_tags_read"]) {
      await db`update roles set ${db(permission)} = false where id = ${fixture.customRoleId}`;
      expect((await getTrailConditionUpdateData("member", fixture.tenantId, trailId)).accessDenied).toBe(true);
      await db`update roles set ${db(permission)} = true where id = ${fixture.customRoleId}`;
    }
    await db`update roles set trail_condition_updates_create = true where id = ${fixture.customRoleId}`;
    try {
      for (const permission of ["trails_read", "trail_statuses_read", "trail_condition_tags_read"]) {
        await db`update roles set ${db(permission)} = false where id = ${fixture.customRoleId}`;
        expect(await createTrailConditionUpdate("member", fixture.tenantId, [trailId], statusId, "keep", []))
          .toEqual({ status: "forbidden" });
        await db`update roles set ${db(permission)} = true where id = ${fixture.customRoleId}`;
      }
      await db`update roles set trail_condition_updates_read = false where id = ${fixture.customRoleId}`;
      expect((await getTrailConditionUpdateData("member", fixture.tenantId, trailId)).accessDenied).toBeUndefined();
      expect(await createTrailConditionUpdate("member", fixture.tenantId, [trailId], statusId, "keep", []))
        .toEqual({ status: "success", count: 1 });
    } finally {
      await db`update roles set trail_condition_updates_create = false, trail_condition_updates_read = true where id = ${fixture.customRoleId}`;
    }
  });

  test("action publishes and rejects malformed forms without revalidation", async () => {
    const data = new FormData();
    data.set("tenantId", fixture.tenantId);
    data.append("trailIds", trailId);
    data.set("statusId", statusId);
    data.set("conditionOperation", "keep");
    const mocks = getMocks();
    data.set("conditionOperation", "invalid");
    expect(await publishAction({ status: "idle" }, data)).toEqual({ status: "invalid" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    data.set("conditionOperation", "keep");
    expect(await publishAction({ status: "idle" }, data)).toEqual({ status: "success", count: 1 });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/trails/${trailId}`);
  });

  test("concurrent publications serialize without losing either tag", async () => {
    const [tag] = await fixture.db`with name as (insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenantId}, 'Concurrent') returning id)
      insert into trail_condition_tags (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
    expect(await createTrailConditionUpdate("owner", fixture.tenantId, [trailId], statusId, "replace", []))
      .toEqual({ status: "success", count: 1 });
    let publications: Promise<Awaited<ReturnType<typeof createTrailConditionUpdate>>[]> | undefined;
    await fixture.db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${fixture.tenantId}, 0))`;
      publications = Promise.all([
        createTrailConditionUpdate("owner", fixture.tenantId, [trailId], null, "add", [tagId]),
        createTrailConditionUpdate("owner", fixture.tenantId, [trailId], null, "add", [tag.id]),
      ]);
      let waiting = 0;
      for (let attempt = 0; attempt < 100 && waiting < 2; attempt++) {
        const [result] = await tx`select count(*)::int as count from pg_locks held
          join pg_locks pending on pending.locktype = held.locktype
            and pending.database = held.database and pending.classid = held.classid
            and pending.objid = held.objid and pending.objsubid = held.objsubid
          where held.pid = pg_backend_pid() and held.locktype = 'advisory'
            and held.granted and not pending.granted`;
        waiting = result.count;
        if (waiting < 2) await tx`select pg_sleep(0.02)`;
      }
      expect(waiting).toBe(2);
    });
    if (!publications) throw new Error("Publications were not started");
    const results = await publications;
    expect(results).toEqual([{ status: "success", count: 1 }, { status: "success", count: 1 }]);
    const history = await getTrailConditionUpdateData("owner", fixture.tenantId, trailId);
    expect(history.updates[0].conditionTags.map((condition) => condition.id).sort()).toEqual([tagId, tag.id].sort());
    expect(history.updates[1].conditionTags).toHaveLength(1);
    expect(history.updates[2].conditionTags).toHaveLength(0);
  });
});
