import { beforeAll, describe, expect, test } from "vitest";
import postgres from "postgres";
import { optionDatabaseFixture } from "./helpers/trail-options.database";

const table = "trail_condition_tags" as const;
const constraints = ["scheduled_action_tags_tag_fkey", "trail_condition_update_tags_tag_fkey"];

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail_condition_tags authorization", () => {
  const fixture = optionDatabaseFixture(table);
  const { asActor, tenant, status, statusName, newName, updatedName, foreignName, customRole } = fixture;
  let db: ReturnType<typeof postgres>;
  beforeAll(() => { db = fixture.db; });

  test("members can read, outsiders cannot, and an unprivileged role cannot write", async () => {
    expect(await asActor("member", (tx) => tx`select id from ${tx(table)}`)).toHaveLength(0);
    await db`update roles set ${db(`${table}_read`)} = true where id = ${customRole}`;
    expect(await asActor("member", (tx) => tx`select id from ${tx(table)}`)).toHaveLength(1);
    expect(await asActor("outsider", (tx) => tx`select id from ${tx(table)}`)).toHaveLength(0);
    await expect(asActor("outsider", (tx) =>
      tx`insert into ${tx(table)} (tenant_id, name_id) values (${tenant}, ${newName})`)).rejects.toMatchObject({ code: "42501" });
    await expect(asActor("member", (tx) =>
      tx`insert into ${tx(table)} (tenant_id, name_id) values (${tenant}, ${newName})`)).rejects.toMatchObject({ code: "42501" });
    expect(await asActor("member", (tx) =>
      tx`update ${tx(table)} set name_id = ${newName} where id = ${status} returning id`)).toHaveLength(0);
    expect(await asActor("member", (tx) =>
      tx`delete from ${tx(table)} where id = ${status} returning id`)).toHaveLength(0);
  });

  test("individual role permissions grant only their corresponding operation", async () => {
    await db`update roles set ${db(`${table}_create`)} = true where id = ${customRole}`;
    const [created] = await asActor("member", (tx) =>
      tx<{ id: string }[]>`insert into ${tx(table)} (tenant_id, name_id) values (${tenant}, ${newName}) returning id`);
    expect(created).toBeDefined();
    expect(await asActor("member", (tx) =>
      tx`update ${tx(table)} set name_id = ${newName} where id = ${status} returning id`)).toHaveLength(0);
    expect(await asActor("member", (tx) =>
      tx`delete from ${tx(table)} where id = ${created.id} returning id`)).toHaveLength(0);

    await db`update roles set ${db(`${table}_create`)} = false, ${db(`${table}_update`)} = true where id = ${customRole}`;
    expect(await asActor("member", (tx) =>
      tx`update multilingual_texts set en = 'Open now' where id = ${statusName} returning id`)).toHaveLength(1);
    expect(await asActor("member", (tx) =>
      tx`update ${tx(table)} set name_id = ${statusName} where id = ${status} returning id`)).toHaveLength(1);
    expect(await asActor("member", (tx) =>
      tx`delete from ${tx(table)} where id = ${created.id} returning id`)).toHaveLength(0);

    await db`update roles set ${db(`${table}_update`)} = false, ${db(`${table}_delete`)} = true where id = ${customRole}`;
    expect(await asActor("member", (tx) =>
      tx`delete from ${tx(table)} where id = ${created.id} returning id`)).toHaveLength(1);
    await expect(asActor("member", (tx) =>
      tx`insert into ${tx(table)} (tenant_id, name_id) values (${tenant}, ${newName})`)).rejects.toMatchObject({ code: "42501" });
  });

  test("owner has full access, tenant boundaries hold, and changes are audited", async () => {
    await expect(asActor("owner", (tx) =>
      tx`insert into ${tx(table)} (tenant_id, name_id) values (${tenant}, ${foreignName})`)).rejects.toMatchObject({ code: "23503" });
    const [created] = await asActor("owner", (tx) =>
      tx<{ id: string }[]>`insert into ${tx(table)} (tenant_id, name_id) values (${tenant}, ${newName}) returning id`);
    expect(await asActor("owner", (tx) =>
      tx`update ${tx(table)} set name_id = ${updatedName} where id = ${created.id} returning id`)).toHaveLength(1);
    expect(await asActor("owner", (tx) =>
      tx`delete from ${tx(table)} where id = ${created.id} returning id`)).toHaveLength(1);
    const events = await db`select operation from data_audit_events where entity_type = ${table} and entity_id = ${created.id} order by id`;
    expect(events.map((event) => event.operation)).toEqual(["create", "update", "delete"]);
  });

  test("report and scheduled action references restrict deletion", async () => {
    const rows = await db`select conname, confdeltype
      from pg_constraint where confrelid = ${table}::regclass
      and conname in ${db(constraints)} order by conname`;
    expect(rows.map((row) => [row.conname, row.confdeltype])).toEqual(
      constraints.map((name) => [name, "r"]),
    );
  });
});
