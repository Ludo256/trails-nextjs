import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { optionDatabaseFixture } from "../trail-reports/helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("member and role management database policies", () => {
  const fixture = optionDatabaseFixture("trail_statuses");

  test("enforces management permissions, role assignment checks and owner protection", async () => {
    const { db, tenant, customRole, asActor } = fixture;
    await db`insert into "user" (id, name, email) values ('target', 'Target', 'target@example.test')`;
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenant}, 'target')`;
    const [ownerRole] = await db`select id from roles where tenant_id = ${tenant} and name = 'owner'`;
    await expect(asActor("owner", (tx) => tx`
      update user_roles set user_id = 'target'
      where tenant_id = ${tenant} and user_id = 'owner' returning user_id`)).rejects.toThrow();
    await expect(asActor("owner", (tx) => tx`
      update user_roles set role_id = ${customRole}
      where tenant_id = ${tenant} and user_id = 'owner' returning role_id`)).rejects.toThrow();
    await expect(asActor("owner", (tx) => tx`
      delete from user_roles where tenant_id = ${tenant} and user_id = 'owner' returning user_id`)).rejects.toThrow();
    const invite = (role: string | null) => asActor("member", (tx) => tx`insert into invitations
      (tenant_id, email, role_id, token_hash, invited_by, expires_at)
      values (${tenant}, 'new@example.test', ${role}, ${randomUUID()}, 'member', now() + interval '1 day')`);
    await expect(invite(null)).rejects.toThrow();
    expect(await asActor("member", (tx) => tx`delete from organization_memberships where tenant_id = ${tenant} and user_id = 'target' returning user_id`)).toHaveLength(0);
    await db`update roles set members_manage = true where id = ${customRole}`;
    await invite(null);
    await expect(invite(customRole)).rejects.toThrow();
    expect(await asActor("member", (tx) => tx`delete from organization_memberships where tenant_id = ${tenant} and user_id = 'owner' returning user_id`)).toHaveLength(0);
    expect(await asActor("member", (tx) => tx`delete from organization_memberships where tenant_id = ${tenant} and user_id = 'target' returning user_id`)).toHaveLength(1);
    await db`update roles set roles_assign = true where id = ${customRole}`;
    await invite(customRole);
    await expect(invite(ownerRole.id)).rejects.toThrow();
    expect(await asActor("member", (tx) => tx`update roles set trails_create = true where id = ${customRole} returning id`)).toHaveLength(0);
    await db`update roles set roles_manage = true where id = ${customRole}`;
    await expect(asActor("member", (tx) => tx`update roles set trails_create = true where id = ${customRole} returning id`)).rejects.toThrow();
    expect(await asActor("member", (tx) => tx`update roles set trails_create = false where id = ${ownerRole.id} returning id`)).toHaveLength(0);
    expect(await asActor("outsider", (tx) => tx`delete from roles where id = ${customRole} returning id`)).toHaveLength(0);
  });

  test("upgrade is repeatable and defaults existing custom roles to disabled", async () => {
    const { db, tenant, customRole } = fixture;
    await db.unsafe(`CREATE OR REPLACE FUNCTION organization_can(p_tenant uuid, p_permission text) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog BEGIN ATOMIC SELECT false; END;`);
    await db`alter table roles drop column roles_manage, drop column members_manage`;
    await db.unsafe(await readFile("tests/sql/upgrade-role-assignment-permission.sql", "utf8")).simple();
    const upgrade = await readFile("tests/sql/upgrade-member-role-management.sql", "utf8");
    await db.unsafe(upgrade).simple();
    await db.unsafe(upgrade).simple();
    const [owner] = await db`select roles_manage, members_manage from roles where tenant_id = ${tenant} and name = 'owner'`;
    const [custom] = await db`select roles_manage, members_manage from roles where id = ${customRole}`;
    expect(owner).toMatchObject({ roles_manage: true, members_manage: true });
    expect(custom).toMatchObject({ roles_manage: false, members_manage: false });
    const [allowed] = await fixture.asActor("owner", (tx) => tx`select organization_can(${tenant}, 'roles_manage') as roles, organization_can(${tenant}, 'members_manage') as members`);
    expect(allowed).toMatchObject({ roles: true, members: true });
    await expect(db.unsafe(await readFile("tests/sql/upgrade-role-assignment-permission.sql", "utf8")).simple()).rejects.toThrow();
    await db`rollback`;
    const [stillAllowed] = await fixture.asActor("owner", (tx) => tx`select organization_can(${tenant}, 'roles_manage') as allowed`);
    expect(stillAllowed.allowed).toBe(true);
  });
});
