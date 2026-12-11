import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { permissionKeys } from "@/src/lib/role-permissions";
import { optionDatabaseFixture } from "../trails/helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("permission delegation database policies", () => {
  const fixture = optionDatabaseFixture("trail_statuses");

  test("rejects every permission the actor lacks and allows held permissions", async () => {
    const { db, tenant, customRole, asActor } = fixture;
    await db`update roles set roles_manage = true, trails_create = true where id = ${customRole}`;
    for (const key of permissionKeys) {
      const [result] = await asActor("member", (tx) => tx`
        select organization_can_grant_permissions(${tenant}, jsonb_build_object(${key}::text, true)) as allowed`);
      expect(result.allowed, key).toBe(key === "roles_manage" || key === "trails_create" || key === "trails_read");
      const [owner] = await asActor("owner", (tx) => tx`
        select organization_can_grant_permissions(${tenant}, jsonb_build_object(${key}::text, true)) as allowed`);
      expect(owner.allowed, key).toBe(true);
    }
    const [unknown] = await asActor("owner", (tx) => tx`
      select organization_can_grant_permissions(${tenant}, '{"not_a_permission": true}'::jsonb) as allowed`);
    expect(unknown.allowed).toBe(false);
    const [outsider] = await asActor("outsider", (tx) => tx`
      select organization_can_grant_permissions(${tenant}, '{}'::jsonb) as allowed`);
    expect(outsider.allowed).toBe(false);
    const [effectiveRead] = await asActor("member", (tx) => tx`
      select organization_can(${tenant}, 'trails_read') as allowed,
        organization_can(${tenant}, 'trail_statuses_read') as other_allowed`);
    expect(effectiveRead).toEqual({ allowed: true, other_allowed: false });
    await expect(asActor("member", (tx) => tx`
      update roles set trails_delete = true where id = ${customRole}`)).rejects.toThrow();
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenant}, 'Elevated') returning id`;
    await expect(asActor("member", (tx) => tx`
      insert into roles (tenant_id, name_id, trails_delete) values (${tenant}, ${name.id}, true)`)).rejects.toThrow();
    await asActor("owner", (tx) => tx`
      insert into roles (tenant_id, name_id, trails_delete) values (${tenant}, ${name.id}, true)`);
  });

  test("protects direct role assignments and invitations", async () => {
    const { db, tenant, customRole, asActor } = fixture;
    await db`insert into "user" (id, name, email) values ('target', 'Target', 'target@example.test')`;
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenant}, 'target')`;
    await db`update roles set roles_assign = true, members_manage = true, trails_create = false where id = ${customRole}`;
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenant}, 'Elevated') returning id`;
    const [role] = await db`insert into roles (tenant_id, name_id, trails_create) values (${tenant}, ${name.id}, true) returning id`;
    const assign = () => asActor("member", (tx) => tx`insert into user_roles (tenant_id, user_id, role_id) values (${tenant}, 'target', ${role.id})`);
    const invite = () => asActor("member", (tx) => tx`insert into invitations
      (tenant_id, email, role_id, token_hash, invited_by, expires_at)
      values (${tenant}, 'new@example.test', ${role.id}, ${randomUUID()}, 'member', now() + interval '1 day')`);
    await expect(assign()).rejects.toThrow();
    await expect(invite()).rejects.toThrow();
    await db`update roles set trails_create = true where id = ${customRole}`;
    await assign();
    await invite();
    await asActor("member", (tx) => tx`update user_roles set role_id = ${customRole} where tenant_id = ${tenant} and user_id = 'target'`);
    await db`update roles set trails_create = false where id = ${customRole}`;
    await expect(asActor("member", (tx) => tx`
      update user_roles set role_id = ${role.id} where tenant_id = ${tenant} and user_id = 'target'`)).rejects.toThrow();
  });
});
