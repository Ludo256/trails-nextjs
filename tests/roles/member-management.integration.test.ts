import { afterEach, describe, expect, test, vi } from "vitest";
import { getMocks } from "../trail-reports/helpers/option-action-mocks";
import { optionIntegrationFixture } from "../trail-reports/helpers/trail-options.integration";
import { updateCustomRole, updateOrganization } from "@/app/actions/organizations";
import { getOrganizationView } from "@/src/services/organizations";

afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("member and role management", () => {
  const mocks = getMocks();
  const fixture = optionIntegrationFixture("status");

  test("member managers invite without a role, require assignment permission for a role, and remove non-owners", async () => {
    const { db, tenantId, otherTenantId, customRoleId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    await db`insert into "user" (id, name, email) values ('target', 'Target', 'target@example.test')`;
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenantId}, 'target')`;
    const invite = (roleId: string, tenant = tenantId) => {
      const data = new FormData();
      data.set("kind", "invite"); data.set("tenantId", tenant);
      data.set("email", "new@example.test"); data.set("roleId", roleId);
      return data;
    };
    const remove = (userId: string) => {
      const data = new FormData();
      data.set("kind", "remove"); data.set("tenantId", tenantId); data.set("userId", userId);
      return data;
    };
    const submit = (data: FormData) => updateOrganization({ status: "idle" }, data);
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    expect(await submit(invite(""))).toEqual({ status: "forbidden" });
    expect(await submit(remove("target"))).toEqual({ status: "forbidden" });
    await db`update roles set members_manage = true where id = ${customRoleId}`;
    expect((await getOrganizationView("member", tenantId)).selected?.permissions.members_manage).toBe(true);
    expect(await submit(invite(customRoleId))).toEqual({ status: "forbidden" });
    expect(await submit(invite(""))).toMatchObject({ status: "success" });
    expect(await submit(invite("", otherTenantId))).toEqual({ status: "forbidden" });
    expect(await submit(remove("owner"))).toEqual({ status: "forbidden" });
    expect(await submit(remove("target"))).toEqual({ status: "success" });
    await db`update roles set roles_assign = true where id = ${customRoleId}`;
    expect(await submit(invite(customRoleId))).toMatchObject({ status: "success" });
    const [saved] = await db`select role_id from invitations where tenant_id = ${tenantId} and role_id is not null`;
    expect(saved.role_id).toBe(customRoleId);
  });

  test("role editors create, edit and delete roles but cannot assign or manage members without those permissions", async () => {
    const { db, tenantId, customRoleId } = fixture;
    await db`update roles set roles_manage = true, members_manage = false, roles_assign = false, trails_create = true where id = ${customRoleId}`;
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    const data = new FormData();
    data.set("kind", "roleSave"); data.set("tenantId", tenantId);
    data.set("en", "Created"); data.set("fr", "Créé");
    data.append("permissions", "trails_create");
    expect(await updateCustomRole({ status: "idle" }, data)).toEqual({ status: "success" });
    const [created] = await db`select r.id from roles r join multilingual_texts n on n.id = r.name_id where n.en = 'Created'`;
    data.set("id", created.id); data.set("en", "Edited");
    expect(await updateCustomRole({ status: "idle" }, data)).toEqual({ status: "success" });
    const [renamed] = await db`select n.en from roles r join multilingual_texts n on n.id = r.name_id where r.id = ${created.id}`;
    expect(renamed.en).toBe("Edited");
    const assign = new FormData();
    assign.set("kind", "role"); assign.set("tenantId", tenantId);
    assign.set("userId", "member"); assign.set("roleId", created.id);
    expect(await updateOrganization({ status: "idle" }, assign)).toEqual({ status: "forbidden" });
    const remove = new FormData();
    remove.set("kind", "remove"); remove.set("tenantId", tenantId); remove.set("userId", "owner");
    expect(await updateOrganization({ status: "idle" }, remove)).toEqual({ status: "forbidden" });
    const owner = await db`select id from roles where tenant_id = ${tenantId} and name = 'owner'`;
    data.set("id", owner[0].id);
    expect(await updateCustomRole({ status: "idle" }, data)).toEqual({ status: "conflict" });
    data.set("id", created.id); data.set("kind", "roleDelete");
    expect(await updateCustomRole({ status: "idle" }, data)).toEqual({ status: "success" });
    expect(await db`select id from multilingual_texts where en = 'Edited'`).toHaveLength(0);
  });

  test("role editors cannot grant permissions they lack to their own role", async () => {
    const { db, tenantId, customRoleId } = fixture;
    await db`update roles set roles_manage = true, members_manage = false where id = ${customRoleId}`;
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    const data = new FormData();
    data.set("kind", "roleSave"); data.set("tenantId", tenantId); data.set("id", customRoleId);
    data.set("en", "Staff"); data.set("fr", "Personnel");
    data.append("permissions", "roles_manage"); data.append("permissions", "members_manage");
    expect(await updateCustomRole({ status: "idle" }, data)).toEqual({ status: "forbidden" });
    expect((await getOrganizationView("member", tenantId)).selected?.permissions.members_manage).toBe(false);
  });

  test("role managers cannot change their own permissions through a custom role or self-assign a stronger role", async () => {
    const { db, tenantId, customRoleId } = fixture;
    await db`update roles set roles_manage = true, roles_assign = true, trails_create = true where id = ${customRoleId}`;
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Stronger role') returning id`;
    const [strongerRole] = await db`insert into roles (tenant_id, name_id, trails_delete)
      values (${tenantId}, ${name.id}, true) returning id`;
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });

    const edit = new FormData();
    edit.set("kind", "roleSave"); edit.set("tenantId", tenantId); edit.set("id", customRoleId);
    edit.set("en", "Staff"); edit.set("fr", "Personnel");
    edit.append("permissions", "roles_manage"); edit.append("permissions", "roles_assign");
    expect(await updateCustomRole({ status: "idle" }, edit)).toEqual({ status: "forbidden" });

    const assign = new FormData();
    assign.set("kind", "role"); assign.set("tenantId", tenantId);
    assign.set("userId", "member"); assign.set("roleId", strongerRole.id);
    expect(await updateOrganization({ status: "idle" }, assign)).toEqual({ status: "forbidden" });
    expect((await getOrganizationView("member", tenantId)).selected?.permissions).toMatchObject({
      roles_manage: true, roles_assign: true, trails_create: true, trails_delete: false,
    });
  });

  test("the last owner cannot be removed or downgraded", async () => {
    const { tenantId, customRoleId } = fixture;
    mocks.requireSession.mockResolvedValue({ user: { id: "owner" } });
    const downgrade = new FormData();
    downgrade.set("kind", "role"); downgrade.set("tenantId", tenantId);
    downgrade.set("userId", "owner"); downgrade.set("roleId", customRoleId);
    expect(await updateOrganization({ status: "idle" }, downgrade)).toEqual({ status: "forbidden" });

    const remove = new FormData();
    remove.set("kind", "remove"); remove.set("tenantId", tenantId); remove.set("userId", "owner");
    expect(await updateOrganization({ status: "idle" }, remove)).toEqual({ status: "forbidden" });
  });

  test("a member manager can remove their own membership", async () => {
    const { db, tenantId, customRoleId } = fixture;
    await db`update roles set members_manage = true where id = ${customRoleId}`;
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    const form = new FormData();
    form.set("kind", "remove"); form.set("tenantId", tenantId); form.set("userId", "member");
    expect(await updateOrganization({ status: "idle" }, form)).toEqual({ status: "success" });
    expect(await db`select user_id from organization_memberships where tenant_id = ${tenantId} and user_id = 'member'`).toHaveLength(0);
    expect(await db`select user_id from user_roles where tenant_id = ${tenantId} and user_id = 'member'`).toHaveLength(0);
  });
});
