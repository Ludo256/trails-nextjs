import { afterEach, describe, expect, test, vi } from "vitest";
import { getMocks } from "../trails/helpers/option-action-mocks";
import { optionIntegrationFixture } from "../trails/helpers/trail-options.integration";
import { updateCustomRole, updateOrganization } from "@/app/actions/organizations";
import { permissionKeys } from "@/src/lib/role-permissions";

afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("permission delegation", () => {
  const mocks = getMocks();
  const fixture = optionIntegrationFixture("status");

  test("role creation and editing require every requested permission, including administrative permissions", async () => {
    const { db, tenantId, customRoleId } = fixture;
    await db`update roles set roles_manage = true, trails_create = true where id = ${customRoleId}`;
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    const form = new FormData();
    form.set("kind", "roleSave"); form.set("tenantId", tenantId);
    form.set("en", "Delegated"); form.set("fr", "Délégué");
    form.append("permissions", "trails_create");
    form.append("permissions", "trails_delete");
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "forbidden" });
    expect(await db`select id from multilingual_texts where en = 'Delegated'`).toHaveLength(0);
    form.delete("permissions");
    form.append("permissions", "trails_create");
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "success" });
    const [role] = await db`select r.id, r.name_id from roles r join multilingual_texts n on n.id = r.name_id where n.en = 'Delegated'`;
    form.set("id", role.id);
    for (const key of permissionKeys.filter((key) => key !== "trails_create" && key !== "roles_manage")) {
      form.set("en", key === "trails_read" ? "Delegated" : "Should not be saved");
      form.append("permissions", key);
      expect(await updateCustomRole({ status: "idle" }, form), key).toEqual(
        key === "trails_read" ? { status: "success" } : { status: "forbidden" },
      );
      form.delete("permissions");
      form.append("permissions", "trails_create");
    }
    const [name] = await db`select en from multilingual_texts where id = ${role.name_id}`;
    expect(name.en).toBe("Delegated");
    form.append("permissions", "roles_manage");
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "success" });
    mocks.requireSession.mockResolvedValue({ user: { id: "owner" } });
    form.delete("permissions");
    for (const key of permissionKeys) form.append("permissions", key);
    expect(await updateCustomRole({ status: "idle" }, form)).toEqual({ status: "success" });
  });

  test("assignments and invitations reject roles beyond the actor's permissions", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    const { db, tenantId, customRoleId } = fixture;
    await db`insert into "user" (id, name, email) values ('target', 'Target', 'target@example.test')`;
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenantId}, 'target')`;
    await db`update roles set roles_assign = true, members_manage = true, trails_create = true where id = ${customRoleId}`;
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Elevated') returning id`;
    const [role] = await db`insert into roles (tenant_id, name_id, trails_create, trails_delete)
      values (${tenantId}, ${name.id}, true, true) returning id`;
    const form = new FormData();
    form.set("tenantId", tenantId); form.set("roleId", role.id); form.set("kind", "role"); form.set("userId", "target");
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    expect(await updateOrganization({ status: "idle" }, form)).toEqual({ status: "forbidden" });
    form.set("kind", "invite"); form.set("email", "new@example.test");
    expect(await updateOrganization({ status: "idle" }, form)).toEqual({ status: "forbidden" });
    expect(await db`select id from invitations where tenant_id = ${tenantId}`).toHaveLength(0);
    await db`update roles set trails_delete = true where id = ${customRoleId}`;
    expect(await updateOrganization({ status: "idle" }, form)).toMatchObject({ status: "success" });
    form.set("kind", "role");
    expect(await updateOrganization({ status: "idle" }, form)).toEqual({ status: "success" });
    await db`update roles set trails_delete = false where id = ${customRoleId}`;
    expect(await updateOrganization({ status: "idle" }, form)).toEqual({ status: "success" });
    form.set("roleId", "");
    expect(await updateOrganization({ status: "idle" }, form)).toEqual({ status: "success" });
    expect(await db`select role_id from user_roles where tenant_id = ${tenantId} and user_id = 'target'`).toHaveLength(0);
  });
});
