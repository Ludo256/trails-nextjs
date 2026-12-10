import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { getMocks } from "../trail-reports/helpers/option-action-mocks";
import { optionIntegrationFixture } from "../trail-reports/helpers/trail-options.integration";
import { updateCustomRole, updateOrganization } from "@/app/actions/organizations";
import { getOrganizationView } from "@/src/services/organizations";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("role assignment permission", () => {
  const mocks = getMocks();
  const fixture = optionIntegrationFixture("status");

  test("owners can grant and revoke the permission on custom roles", async () => {
    const form = new FormData();
    form.set("kind", "roleSave");
    form.set("tenantId", fixture.tenantId);
    form.set("id", fixture.customRoleId);
    form.set("en", "Staff");
    form.set("fr", "Personnel");
    form.append("permissions", "roles_assign");
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "success" });
    expect((await getOrganizationView("member", fixture.tenantId)).selected?.permissions.roles_assign).toBe(true);
    form.delete("permissions");
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "success" });
    expect((await getOrganizationView("member", fixture.tenantId)).selected?.permissions.roles_assign).toBe(false);
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    form.append("permissions", "roles_assign");
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "forbidden" });
  });

  test("enforces role assignment permission and owner and tenant boundaries", async () => {
    const { db, tenantId, otherTenantId, customRoleId } = fixture;
    await db`insert into "user" (id, name, email) values ('target', 'Target', 'target@example.test')`;
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenantId}, 'target')`;
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Other role') returning id`;
    const [role] = await db`insert into roles (tenant_id, name_id, trails_create) values (${tenantId}, ${name.id}, true) returning id`;
    const [ownerRole] = await db`select id from roles where tenant_id = ${tenantId} and name = 'owner'`;
    const foreignId = randomUUID();
    const [foreignName] = await db`insert into multilingual_texts (tenant_id, en) values (${otherTenantId}, 'Foreign') returning id`;
    await db`insert into roles (id, tenant_id, name_id) values (${foreignId}, ${otherTenantId}, ${foreignName.id})`;

    const form = (userId: string, roleId: string, tenant = tenantId) => {
      const data = new FormData();
      data.set("kind", "role"); data.set("tenantId", tenant);
      data.set("userId", userId); data.set("roleId", roleId);
      return data;
    };
    const submit = (data: FormData) => updateOrganization({ status: "idle" }, data);
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    expect(await submit(form("target", role.id))).toEqual({ status: "forbidden" });
    await db`update roles set roles_assign = true, trails_create = true where id = ${customRoleId}`;
    expect((await getOrganizationView("member", tenantId)).selected?.permissions.roles_assign).toBe(true);
    expect(await submit(form("target", role.id))).toEqual({ status: "success" });
    expect(await submit(form("target", customRoleId))).toEqual({ status: "success" });
    expect(await submit(form("target", ""))).toEqual({ status: "success" });
    expect(await submit(form("owner", role.id))).toEqual({ status: "forbidden" });
    expect(await submit(form("target", ownerRole.id))).toEqual({ status: "invalid" });
    expect(await submit(form("target", foreignId))).toEqual({ status: "invalid" });
    expect(await submit(form("outsider", foreignId, otherTenantId))).toEqual({ status: "forbidden" });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");

    const removeMember = new FormData();
    removeMember.set("kind", "remove"); removeMember.set("tenantId", tenantId); removeMember.set("userId", "target");
    expect(await submit(removeMember)).toEqual({ status: "forbidden" });

    expect(await submit(form("member", role.id))).toEqual({ status: "success" });
    expect((await getOrganizationView("member", tenantId)).selected?.permissions.roles_assign).toBe(false);
    expect(await submit(form("target", role.id))).toEqual({ status: "forbidden" });
  });
});
