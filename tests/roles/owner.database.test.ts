import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { permissionKeys } from "@/src/lib/role-permissions";
import { optionDatabaseFixture } from "../trails/helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("owner system role", () => {
  const fixture = optionDatabaseFixture("trail_statuses");

  test("normalizes owner rows, grants known permissions only, and isolates tenants", async () => {
    const { db, tenant, asActor, customRole } = fixture;
    const otherTenant = randomUUID();
    const memberTenant = randomUUID();
    await db`select set_config('app.user_id', 'owner', false)`;
    await db`select create_organization(${otherTenant}::uuid, 'Second organization')`;
    await db`select set_config('app.user_id', 'member', false)`;
    await db`select create_organization(${memberTenant}::uuid, 'Member organization')`;
    const roles = await db`select * from roles where name = 'owner' and tenant_id in ${db([tenant, otherTenant])}`;
    expect(roles).toHaveLength(2);
    for (const role of roles) {
      for (const key of permissionKeys) expect(role[key], key).toBe(true);
    }

    for (const key of permissionKeys) {
      const [result] = await asActor("owner", (tx) => tx`select organization_can(${tenant}, ${key}) as allowed`);
      expect(result.allowed, key).toBe(true);
    }
    const [unknown] = await asActor("owner", (tx) => tx`select organization_can(${tenant}, 'not_a_permission') as allowed`);
    const [foreign] = await asActor("member", (tx) => tx`select organization_can(${otherTenant}, 'trails_create') as allowed`);
    const [foreignOwner] = await asActor("owner", (tx) => tx`select organization_can(${memberTenant}, 'trails_create') as allowed`);
    expect(unknown.allowed).toBe(false);
    expect(foreign.allowed).toBe(false);
    expect(foreignOwner.allowed).toBe(false);
    expect(await asActor("owner", (tx) => tx`update roles set trails_create = false where tenant_id = ${tenant} and name = 'owner' returning id`)).toHaveLength(0);

    await db`update roles set trails_create = false where tenant_id = ${tenant} and name = 'owner'`;
    const [owner] = await db`select trails_create from roles where tenant_id = ${tenant} and name = 'owner'`;
    const [custom] = await db`select trails_create from roles where id = ${customRole}`;
    expect(owner.trails_create).toBe(true);
    expect(custom.trails_create).toBe(false);

    const columns = await db`select column_name from information_schema.columns
      where table_schema = current_schema() and table_name = 'roles' and data_type = 'boolean'`;
    expect(columns.map((column) => column.column_name).sort()).toEqual([...permissionKeys].sort());
  });

  test("upgrade backfills existing owners without changing custom roles", async () => {
    const { db, tenant, customRole } = fixture;
    await db`drop trigger roles_normalize_owner_permissions on roles`;
    await db`update roles set trails_create = false, displays_delete = false where tenant_id = ${tenant} and name = 'owner'`;
    await db`update roles set trails_create = true where id = ${customRole}`;
    await db.unsafe(await readFile("tests/sql/upgrade-owner-permissions.sql", "utf8")).simple();
    await db.unsafe(await readFile("tests/sql/upgrade-owner-permissions.sql", "utf8")).simple();
    const [owner] = await db`select * from roles where tenant_id = ${tenant} and name = 'owner'`;
    for (const key of permissionKeys) expect(owner[key], key).toBe(true);
    const [custom] = await db`select trails_create, displays_delete from roles where id = ${customRole}`;
    expect(custom).toMatchObject({ trails_create: true, displays_delete: false });
  });

  test("upgrade supports the earlier permission column names", async () => {
    const { db, tenant } = fixture;
    await db`drop trigger roles_normalize_owner_permissions on roles`;
    for (const action of ["create", "update", "delete"]) {
      await db`alter table roles rename column ${db(`trail_statuses_${action}`)} to ${db(`statuses_${action}`)}`;
      await db`alter table roles rename column ${db(`trail_condition_tags_${action}`)} to ${db(`comments_${action}`)}`;
    }
    await db`update roles set statuses_create = false, comments_delete = false where tenant_id = ${tenant} and name = 'owner'`;
    await db.unsafe(await readFile("tests/sql/upgrade-owner-permissions.sql", "utf8")).simple();
    const [owner] = await db`select to_jsonb(r) as fields from roles r where tenant_id = ${tenant} and name = 'owner'`;
    for (const key of permissionKeys) {
      const legacyKey = key
        .replace(/^trail_statuses_(create|update|delete)$/, "statuses_$1")
        .replace(/^trail_condition_tags_(create|update|delete)$/, "comments_$1");
      expect(owner.fields[legacyKey], legacyKey).toBe(true);
    }
  });
});
