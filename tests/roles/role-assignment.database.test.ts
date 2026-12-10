import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { optionDatabaseFixture } from "../trail-reports/helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("role assignment database policies", () => {
  const fixture = optionDatabaseFixture("trail_statuses");

  test("requires permission and protects owners and tenant boundaries at the database layer", async () => {
    const { db, tenant, customRole, asActor, status } = fixture;
    await db`insert into "user" (id, name, email) values ('target', 'Target', 'target@example.test')`;
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenant}, 'target')`;
    const [ownerRole] = await db`select id from roles where tenant_id = ${tenant} and name = 'owner'`;
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenant}, 'Second') returning id`;
    const [second] = await db`insert into roles (tenant_id, name_id) values (${tenant}, ${name.id}) returning id`;
    await expect(asActor("member", (tx) => tx`insert into user_roles (tenant_id, user_id, role_id) values (${tenant}, 'target', ${second.id})`)).rejects.toThrow();
    await db`update roles set roles_assign = true where id = ${customRole}`;
    await asActor("member", (tx) => tx`insert into user_roles (tenant_id, user_id, role_id) values (${tenant}, 'target', ${second.id})`);
    expect(await asActor("member", (tx) => tx`update user_roles set role_id = ${customRole} where tenant_id = ${tenant} and user_id = 'target' returning role_id`)).toHaveLength(1);
    expect(await asActor("member", (tx) => tx`delete from user_roles where tenant_id = ${tenant} and user_id = 'owner' returning role_id`)).toHaveLength(0);
    expect(await asActor("member", (tx) => tx`update user_roles set role_id = ${second.id} where tenant_id = ${tenant} and user_id = 'owner' returning role_id`)).toHaveLength(0);
    await expect(asActor("member", (tx) => tx`update user_roles set role_id = ${ownerRole.id} where tenant_id = ${tenant} and user_id = 'target'`)).rejects.toThrow();
    await expect(asActor("member", (tx) => tx`insert into user_roles (tenant_id, user_id, role_id) values (${tenant}, 'target', ${status})`)).rejects.toThrow();
    expect(await asActor("outsider", (tx) => tx`delete from user_roles where tenant_id = ${tenant} and user_id = 'target' returning role_id`)).toHaveLength(0);
    expect(await asActor("member", (tx) => tx`update user_roles set role_id = ${second.id} where tenant_id = ${tenant} and user_id = 'member' returning role_id`)).toHaveLength(1);
    expect(await asActor("member", (tx) => tx`delete from user_roles where tenant_id = ${tenant} and user_id = 'target' returning role_id`)).toHaveLength(0);
  });

  test("upgrade adds permission safely and is repeatable", async () => {
    const { db, tenant, customRole } = fixture;
    await db`drop policy user_roles_insert on user_roles`;
    await db`drop policy user_roles_update on user_roles`;
    await db`drop policy user_roles_delete on user_roles`;
    await db.unsafe(`CREATE OR REPLACE FUNCTION organization_can(p_tenant uuid, p_permission text) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
      BEGIN ATOMIC SELECT false; END;`);
    await db`alter table roles drop column roles_assign, drop column roles_manage, drop column members_manage`;
    const upgrade = await readFile("tests/sql/upgrade-role-assignment-permission.sql", "utf8");
    await db.unsafe(upgrade).simple();
    await db.unsafe(upgrade).simple();
    const [owner] = await db`select roles_assign from roles where tenant_id = ${tenant} and name = 'owner'`;
    const [custom] = await db`select roles_assign from roles where id = ${customRole}`;
    expect(owner.roles_assign).toBe(true);
    expect(custom.roles_assign).toBe(false);
    const [allowed] = await fixture.asActor("owner", (tx) => tx`select organization_can(${tenant}, 'roles_assign') as allowed`);
    expect(allowed.allowed).toBe(true);
  });
});
