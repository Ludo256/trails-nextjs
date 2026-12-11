import { beforeAll, describe, expect, test } from "vitest";
import { optionDatabaseFixture } from "./helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("condition publication database policies", () => {
  const fixture = optionDatabaseFixture("trail_statuses");
  let trailId: string;
  let actionId: string;
  let updateId: string;
  let tagId: string;

  beforeAll(async () => {
    const [trail] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${fixture.statusName}, 'easy', false, false, false) returning id`;
    trailId = trail.id;
    const [tag] = await fixture.db`insert into trail_condition_tags (tenant_id, name_id)
      values (${fixture.tenant}, ${fixture.newName}) returning id`;
    tagId = tag.id;
    const [action] = await fixture.db`insert into scheduled_actions
      (tenant_id, trail_id, status_id, author_id, effective_at, applied_at)
      values (${fixture.tenant}, ${trailId}, ${fixture.status}, 'owner', now(), now()) returning id`;
    actionId = action.id;
    const [update] = await fixture.db`insert into trail_condition_updates
      (tenant_id, trail_id, action_id, status_id, author_id, effective_at)
      select tenant_id, trail_id, id, status_id, author_id, effective_at from scheduled_actions where id = ${actionId} returning id`;
    updateId = update.id;
    await fixture.db`insert into trail_condition_update_tags (tenant_id, condition_update_id, condition_tag_id)
      values (${fixture.tenant}, ${updateId}, ${tagId})`;
    await fixture.db`insert into scheduled_action_tags (tenant_id, action_id, condition_tag_id, operation)
      values (${fixture.tenant}, ${actionId}, ${tagId}, 'add')`;
  });

  test("read permission gates history and write permission does not cross tenants", async () => {
    expect(await fixture.asActor("member", (tx) => tx`select id from trail_condition_updates where id = ${updateId}`)).toHaveLength(0);
    await fixture.db`update roles set trail_condition_updates_read = true where id = ${fixture.customRole}`;
    expect(await fixture.asActor("member", (tx) => tx`select id from trail_condition_updates where id = ${updateId}`)).toHaveLength(1);
    expect(await fixture.asActor("outsider", (tx) => tx`select id from trail_condition_updates where id = ${updateId}`)).toHaveLength(0);
    await expect(fixture.asActor("member", (tx) => tx`insert into scheduled_actions
      (tenant_id, trail_id, status_id, author_id, effective_at, applied_at)
      values (${fixture.tenant}, ${trailId}, ${fixture.status}, 'member', now(), now())`)).rejects.toMatchObject({ code: "42501" });
    await fixture.db`update roles set trail_condition_updates_create = true where id = ${fixture.customRole}`;
    await expect(fixture.asActor("outsider", (tx) => tx`insert into scheduled_actions
      (tenant_id, trail_id, status_id, author_id, effective_at, applied_at)
      values (${fixture.tenant}, ${trailId}, ${fixture.status}, 'outsider', now(), now())`)).rejects.toMatchObject({ code: "42501" });
    await expect(fixture.asActor("member", (tx) => tx`insert into scheduled_actions
      (tenant_id, trail_id, status_id, author_id, effective_at, applied_at)
      values (${fixture.tenant}, ${trailId}, ${fixture.status}, 'owner', now(), now())`)).rejects.toMatchObject({ code: "42501" });
  });

  test("even an owner cannot modify or delete published updates, actions or tags", async () => {
    expect(await fixture.asActor("owner", (tx) => tx`update trail_condition_updates set description = 'changed' where id = ${updateId} returning id`)).toHaveLength(0);
    expect(await fixture.asActor("owner", (tx) => tx`delete from trail_condition_updates where id = ${updateId} returning id`)).toHaveLength(0);
    expect(await fixture.asActor("owner", (tx) => tx`update scheduled_actions set description = 'changed' where id = ${actionId} returning id`)).toHaveLength(0);
    expect(await fixture.asActor("owner", (tx) => tx`delete from scheduled_actions where id = ${actionId} returning id`)).toHaveLength(0);
    expect(await fixture.asActor("owner", (tx) => tx`delete from trail_condition_update_tags where condition_update_id = ${updateId} returning condition_tag_id`)).toHaveLength(0);
    expect(await fixture.asActor("owner", (tx) => tx`delete from scheduled_action_tags where action_id = ${actionId} returning condition_tag_id`)).toHaveLength(0);
    const [other] = await fixture.db`insert into trail_condition_tags (tenant_id, name_id)
      values (${fixture.tenant}, ${fixture.updatedName}) returning id`;
    await expect(fixture.asActor("owner", (tx) => tx`insert into trail_condition_update_tags
      (tenant_id, condition_update_id, condition_tag_id) values (${fixture.tenant}, ${updateId}, ${other.id})`))
      .rejects.toMatchObject({ code: "42501" });
    await expect(fixture.asActor("owner", (tx) => tx`insert into scheduled_action_tags
      (tenant_id, action_id, condition_tag_id, operation) values (${fixture.tenant}, ${actionId}, ${other.id}, 'add')`))
      .rejects.toMatchObject({ code: "42501" });
  });
});
