import { beforeAll, describe, expect, test } from "vitest";
import { optionDatabaseFixture } from "./helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail database policies", () => {
  const fixture = optionDatabaseFixture("trail_statuses");
  let trailId: string;

  beforeAll(async () => {
    const [trail] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${fixture.statusName}, 'easy', false, false, false) returning id`;
    trailId = trail.id;
  });

  test("requires read permission and confines access to the tenant", async () => {
    expect(await fixture.asActor("member", (tx) => tx`select id from trails where id = ${trailId}`)).toHaveLength(0);
    expect(await fixture.asActor("outsider", (tx) => tx`select id from trails where id = ${trailId}`)).toHaveLength(0);
    await fixture.db`update roles set trails_read = true where id = ${fixture.customRole}`;
    expect(await fixture.asActor("member", (tx) => tx`select id from trails where id = ${trailId}`)).toHaveLength(1);
    expect(await fixture.asActor("member", (tx) => tx`update trails set dogs_allowed = true where id = ${trailId} returning id`)).toHaveLength(0);
    await expect(fixture.asActor("member", (tx) => tx`insert into trails
      (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${fixture.newName}, 'easy', false, false, false)`)).rejects.toMatchObject({ code: "42501" });
  });

  test("create, update and archive permissions imply read but not each other", async () => {
    await fixture.db`update roles set trails_read = false, trails_create = true where id = ${fixture.customRole}`;
    expect(await fixture.asActor("member", (tx) => tx`select id from trails where id = ${trailId}`)).toHaveLength(1);
    const [created] = await fixture.asActor("member", (tx) => tx<{ id: string }[]>`insert into trails
      (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${fixture.newName}, 'easy', false, false, false) returning id`);
    expect(await fixture.asActor("member", (tx) => tx`update trails set dogs_allowed = true where id = ${created.id} returning id`)).toHaveLength(0);
    await fixture.db`update roles set trails_create = false, trails_update = true where id = ${fixture.customRole}`;
    expect(await fixture.asActor("member", (tx) => tx`update trails set dogs_allowed = true where id = ${created.id} returning id`)).toHaveLength(1);
    await fixture.db`update roles set trails_update = false, trails_delete = true where id = ${fixture.customRole}`;
    expect(await fixture.asActor("member", (tx) => tx`update trails set archived_at = now() where id = ${created.id} returning id`)).toHaveLength(1);
    expect(await fixture.asActor("member", (tx) => tx`update trails set archived_at = null where id = ${created.id} returning id`)).toHaveLength(0);
    expect(await fixture.asActor("owner", (tx) => tx`delete from trails where id = ${trailId} returning id`)).toHaveLength(0);
  });

  test("tenant-local parent and name constraints and audit capture hold", async () => {
    await expect(fixture.asActor("owner", (tx) => tx`insert into trails
      (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${fixture.foreignName}, 'easy', false, false, false)`)).rejects.toMatchObject({ code: "23503" });
    const [created] = await fixture.asActor("owner", (tx) => tx<{ id: string }[]>`insert into trails
      (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${fixture.updatedName}, 'easy', false, false, false) returning id`);
    await expect(fixture.asActor("owner", (tx) => tx`update trails set parent_id = ${created.id} where id = ${created.id}`))
      .rejects.toMatchObject({ code: "23514" });
    const events = await fixture.db`select operation from data_audit_events where entity_type = 'trails' and entity_id = ${created.id}`;
    expect(events.map((event) => event.operation)).toEqual(["create"]);
  });
});
