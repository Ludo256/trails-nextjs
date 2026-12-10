import { afterEach, describe, expect, test, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { getMocks } from "../trail-reports/helpers/option-action-mocks";
import { optionIntegrationFixture } from "../trail-reports/helpers/trail-options.integration";
import { updateCustomRole, updateOrganization } from "@/app/actions/organizations";
import { acceptInvitation, declineInvitation, getOrganizationView, inspectInvitation } from "@/src/services/organizations";

afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("member and role management", () => {
  const mocks = getMocks();
  const fixture = optionIntegrationFixture("status");

  test("creates a deduplicated batch with individually usable links and a shared role", async () => {
    const { db, tenantId, customRoleId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    await db`insert into "user" (id, name, email) values
      ('batch-one', 'Batch One', 'batch-one@example.test'),
      ('batch-two', 'Batch Two', 'batch-two@example.test'),
      ('batch-three', 'Batch Three', 'batch-three@example.test')`;
    const data = new FormData();
    data.set("kind", "invite"); data.set("tenantId", tenantId);
    data.set("email", " batch-one@example.test, batch-two@example.test;\nbatch-three@example.test\nBATCH-ONE@example.test ");
    data.set("roleId", customRoleId);
    const result = await updateOrganization({ status: "idle" }, data);
    expect(result.status).toBe("success");
    const links = result.invitationLinks!;
    expect(links).toHaveLength(3);
    expect(new Set(links.map((link) => link.url)).size).toBe(3);
    const rows = await db`select email, role_id from invitations
      where tenant_id = ${tenantId} and lower(email) like 'batch-%@example.test'`;
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.role_id === customRoleId)).toBe(true);
    const first = links.find((link) => link.email.toLowerCase() === "batch-one@example.test")!;
    expect(await acceptInvitation("batch-two", first.url)).toEqual({ status: "invalidInvitation" });
    expect(await acceptInvitation("batch-one", first.url)).toEqual({ status: "success" });
  });

  test("rejects an invalid or unauthorized batch without creating any invitations", async () => {
    const { db, tenantId, customRoleId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    const data = new FormData();
    data.set("kind", "invite"); data.set("tenantId", tenantId);
    data.set("email", "batch-valid@example.test, not-an-email"); data.set("roleId", "");
    expect(await updateOrganization({ status: "idle" }, data)).toEqual({ status: "invalid", emailError: true });
    expect(await db`select id from invitations where email = 'batch-valid@example.test'`).toHaveLength(0);
    data.set("email", "batch-valid@example.test; second-valid@example.test");
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    expect(await updateOrganization({ status: "idle" }, data)).toEqual({ status: "forbidden" });
    await db`update roles set members_manage = true, roles_assign = false where id = ${customRoleId}`;
    try {
      data.set("roleId", customRoleId);
      expect(await updateOrganization({ status: "idle" }, data)).toEqual({ status: "forbidden" });
      expect(await db`select id from invitations where email in ('batch-valid@example.test', 'second-valid@example.test')`).toHaveLength(0);
    } finally {
      await db`update roles set members_manage = false where id = ${customRoleId}`;
    }
  });

  test("rejects a batch containing an existing organization member by email", async () => {
    const { db, tenantId } = fixture;
    const data = new FormData();
    data.set("kind", "invite"); data.set("tenantId", tenantId);
    data.set("email", "new-person@example.test, MEMBER@example.test"); data.set("roleId", "");

    expect(await updateOrganization({ status: "idle" }, data)).toEqual({ status: "alreadyMember" });
    expect(await db`select id from invitations
      where tenant_id = ${tenantId} and lower(email) in ('new-person@example.test', 'member@example.test')`).toHaveLength(0);
  });

  test("rolls back the entire batch if an insert fails", async () => {
    const { db, tenantId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db`alter table invitations add constraint test_invitation_batch_failure check (email <> 'batch-failure@example.test')`;
    try {
      const data = new FormData();
      data.set("kind", "invite"); data.set("tenantId", tenantId);
      data.set("email", "batch-before-failure@example.test, batch-failure@example.test");
      data.set("roleId", "");
      expect(await updateOrganization({ status: "idle" }, data)).toEqual({ status: "error" });
      expect(await db`select id from invitations where email in ('batch-before-failure@example.test', 'batch-failure@example.test')`).toHaveLength(0);
      expect(log).toHaveBeenCalled();
    } finally {
      await db`alter table invitations drop constraint test_invitation_batch_failure`;
      log.mockRestore();
    }
  });

  test("the invitation management upgrade can be reapplied", async () => {
    const upgrade = await readFile("tests/sql/upgrade-invitation-management.sql", "utf8");
    await fixture.db.unsafe(upgrade).simple();
    await fixture.db.unsafe(upgrade).simple();
  });

  test("accepted invitations appear as memberships and are no longer pending", async () => {
    const { db, tenantId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    await db`insert into "user" (id, name, email) values ('joiner', 'Joiner', 'joiner@example.test')`;
    const data = new FormData();
    data.set("kind", "invite"); data.set("tenantId", tenantId);
    data.set("email", "joiner@example.test"); data.set("roleId", "");
    const created = await updateOrganization({ status: "idle" }, data);
    const url = created.invitationLinks![0].url;
    expect(await acceptInvitation("joiner", url)).toEqual({ status: "success" });
    expect(await inspectInvitation(url)).toEqual({ status: "accepted", organizationName: "Tenant" });
    const view = await getOrganizationView("owner", tenantId);
    expect(view.selected?.members.some((item) => item.email === "joiner@example.test")).toBe(true);
    expect(view.selected?.invitations.some((item) => item.email === "joiner@example.test")).toBe(false);
    expect((await getOrganizationView("joiner")).organizations.some((item) => item.id === tenantId)).toBe(true);
  });

  test("inspects and declines invitations only for their intended recipient", async () => {
    const { db, tenantId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    await db`insert into "user" (id, name, email) values ('declinee', 'Declinee', 'declinee@example.test')`;
    const data = new FormData();
    data.set("kind", "invite"); data.set("tenantId", tenantId);
    data.set("email", "declinee@example.test"); data.set("roleId", "");
    const created = await updateOrganization({ status: "idle" }, data);
    const url = created.invitationLinks![0].url;
    expect(await inspectInvitation(url)).toEqual({ status: "pending", organizationName: "Tenant" });
    expect(await declineInvitation("member", url)).toEqual({ status: "invalidInvitation" });
    expect(await inspectInvitation(url)).toMatchObject({ status: "pending" });
    expect(await declineInvitation("declinee", url)).toEqual({ status: "success" });
    expect(await inspectInvitation(url)).toMatchObject({ status: "revoked" });
    expect(await acceptInvitation("declinee", url)).toEqual({ status: "invalidInvitation" });
    expect(await inspectInvitation("invalid")).toEqual({ status: "invalid" });
  });

  test("lists and revokes pending and expired invitations without granting unauthorized access", async () => {
    const { db, tenantId, otherTenantId } = fixture;
    vi.stubEnv("BETTER_AUTH_URL", "https://example.test");
    const invite = new FormData();
    invite.set("kind", "invite"); invite.set("tenantId", tenantId);
    invite.set("email", "invitee@example.test"); invite.set("roleId", "");
    await db`insert into "user" (id, name, email) values ('invitee', 'Invitee', 'invitee@example.test')`;
    const created = await updateOrganization({ status: "idle" }, invite);
    expect(created.status).toBe("success");
    const url = created.invitationLinks![0].url;
    const [invitation] = await db`select id from invitations where tenant_id = ${tenantId} and email = 'invitee@example.test'`;
    let view = await getOrganizationView("owner", tenantId);
    expect(view.selected?.invitations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: invitation.id, email: "invitee@example.test", expired: false }),
    ]));
    const revoke = new FormData();
    revoke.set("kind", "revokeInvitation"); revoke.set("tenantId", tenantId); revoke.set("invitationId", invitation.id);
    const copy = new FormData();
    copy.set("kind", "copyInvitation"); copy.set("tenantId", tenantId); copy.set("invitationId", invitation.id);
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    expect(await updateOrganization({ status: "idle" }, revoke)).toEqual({ status: "forbidden" });
    expect(await updateOrganization({ status: "idle" }, copy)).toEqual({ status: "forbidden" });
    mocks.requireSession.mockResolvedValue({ user: { id: "owner" } });
    expect(await updateOrganization({ status: "idle" }, copy)).toEqual({ status: "success", invitationUrl: url });
    revoke.set("tenantId", otherTenantId);
    expect(await updateOrganization({ status: "idle" }, revoke)).toEqual({ status: "forbidden" });
    revoke.set("tenantId", tenantId);
    await db`update invitations set expires_at = now() - interval '1 day' where id = ${invitation.id}`;
    view = await getOrganizationView("owner", tenantId);
    expect(view.selected?.invitations.find((item) => item.id === invitation.id)?.expired).toBe(true);
    expect(await inspectInvitation(url)).toMatchObject({ status: "expired" });
    expect(await updateOrganization({ status: "idle" }, revoke)).toEqual({ status: "success" });
    expect(await updateOrganization({ status: "idle" }, copy)).toEqual({ status: "invalidInvitation" });
    await db`update invitations set expires_at = now() + interval '1 day' where id = ${invitation.id}`;
    expect(await acceptInvitation("invitee", url)).toEqual({ status: "invalidInvitation" });
    expect((await getOrganizationView("owner", tenantId)).selected?.invitations.some((item) => item.id === invitation.id)).toBe(false);
  });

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
