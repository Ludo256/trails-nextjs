import { describe, expect, test, vi } from "vitest";
import { getMocks } from "../trails/helpers/option-action-mocks";
import { optionIntegrationFixture } from "../trails/helpers/trail-options.integration";
import { createOnboardingOrganization } from "@/app/actions/organizations";
import { changeOrganization, getOrganizationView } from "@/src/services/organizations";
import { changeCustomRole } from "@/src/services/roles";
import { permissionKeys } from "@/src/lib/role-permissions";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("organization creation onboarding", () => {
  const mocks = getMocks();
  const fixture = optionIntegrationFixture("status");

  test.each([["en"], ["fr"], ["en", "fr"]])("creates an organization with selected languages %j", async (...languages) => {
    const form = new FormData();
    form.set("name", " Mountain ");
    for (const language of languages) form.append("languages", language);
    const result = await createOnboardingOrganization({ status: "idle" }, form);
    expect(result.status).toBe("success");
    if (result.status !== "success") throw new Error("Expected successful creation");
    const [organization] = await fixture.db`select name, target_languages from organizations where id = ${result.organizationId}`;
    expect(organization.name).toBe("Mountain");
    expect(organization.target_languages).toEqual(languages);
    const view = await getOrganizationView("owner", result.organizationId);
    expect(view.invalidSelection).toBe(false);
    expect(view.organizations.length).toBeGreaterThan(1);
    expect(view.selected).toMatchObject({ id: result.organizationId, name: "Mountain", isOwner: true, languages });
    const roles = view.selected?.roles ?? [];
    expect(roles).toHaveLength(2);
    const administrator = roles.find((role) => role.en === "Administrator");
    const staff = roles.find((role) => role.en === "Staff");
    expect(administrator).toMatchObject({ fr: "Administrateur" });
    expect(staff).toMatchObject({ fr: "Personnel" });
    if (!administrator || !staff) throw new Error("Expected both starter roles");
    for (const key of permissionKeys) {
      expect(administrator[key], key).toBe(true);
      expect(staff[key], key).toBe(!["roles_assign", "roles_manage", "members_manage", "public_permissions_manage"].includes(key));
    }
    const assignments = await fixture.db`select r.name from user_roles ur
      join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
      where ur.tenant_id = ${result.organizationId}`;
    expect(assignments).toMatchObject([{ name: "owner" }]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  test("starter roles can be edited and deleted as ordinary custom roles", async () => {
    const form = new FormData();
    form.set("name", "Starter roles");
    form.append("languages", "en");
    const result = await createOnboardingOrganization({ status: "idle" }, form);
    if (result.status !== "success") throw new Error("Expected successful creation");
    const roles = (await getOrganizationView("owner", result.organizationId)).selected?.roles ?? [];
    const administrator = roles.find((role) => role.en === "Administrator");
    const staff = roles.find((role) => role.en === "Staff");
    if (!administrator || !staff) throw new Error("Expected both starter roles");
    expect(await changeCustomRole("owner", {
      kind: "save", tenantId: result.organizationId, id: administrator.id,
      en: "Manager", fr: "Gestionnaire", permissions: { ...administrator, roles_manage: false },
    })).toEqual({ status: "success" });
    const edited = (await getOrganizationView("owner", result.organizationId)).selected?.roles.find((role) => role.id === administrator.id);
    expect(edited).toMatchObject({ en: "Manager", fr: "Gestionnaire", roles_manage: false });
    expect(await changeCustomRole("owner", {
      kind: "delete", tenantId: result.organizationId, id: staff.id,
    })).toEqual({ status: "success" });
    expect((await getOrganizationView("owner", result.organizationId)).selected?.roles).toHaveLength(1);
  });

  test.each([{ languages: [] }, { languages: ["es"] }, { languages: ["en", "en"] }])("does not create an organization for invalid languages $languages", async ({ languages }) => {
    const form = new FormData();
    form.set("name", "Invalid languages");
    for (const language of languages) form.append("languages", language);
    expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "invalidLanguages" });
    expect(await fixture.db`select id from organizations where name = 'Invalid languages'`).toHaveLength(0);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("the owner can change languages after onboarding", async () => {
    const form = new FormData();
    form.set("name", "Editable");
    form.append("languages", "en");
    const result = await createOnboardingOrganization({ status: "idle" }, form);
    if (result.status !== "success") throw new Error("Expected successful creation");
    expect(await changeOrganization("owner", {
      kind: "languages",
      tenantId: result.organizationId,
      languages: ["fr"],
    })).toEqual({ status: "success" });
    expect((await getOrganizationView("owner", result.organizationId)).selected?.languages).toEqual(["fr"]);
  });

  test("rolls back creation if saving the selected languages fails", async () => {
    await fixture.db.unsafe(`
      create function reject_onboarding_languages() returns trigger language plpgsql as $$
      begin
        if NEW.name = 'Rollback test' then raise exception 'test language update failure'; end if;
        return NEW;
      end $$;
      create trigger reject_onboarding_languages before update on organizations
      for each row execute function reject_onboarding_languages();
    `).simple();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const form = new FormData();
      form.set("name", "Rollback test");
      form.append("languages", "fr");
      expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "error" });
      expect(log).toHaveBeenCalledOnce();
      expect(await fixture.db`select id from organizations where name = 'Rollback test'`).toHaveLength(0);
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      await fixture.db`drop trigger reject_onboarding_languages on organizations`;
      await fixture.db`drop function reject_onboarding_languages()`;
    }
  });

  test("rolls back the organization and starter roles if role provisioning fails", async () => {
    await fixture.db.unsafe(`
      create function reject_starter_role() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from multilingual_texts n where n.id = NEW.name_id and n.en = 'Staff') then
          raise exception 'test starter role failure';
        end if;
        return NEW;
      end $$;
      create trigger reject_starter_role before insert on roles
      for each row execute function reject_starter_role();
    `).simple();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const form = new FormData();
      form.set("name", "Starter rollback");
      form.append("languages", "en");
      expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "error" });
      expect(log).toHaveBeenCalledOnce();
      expect(await fixture.db`select id from organizations where name = 'Starter rollback'`).toHaveLength(0);
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      await fixture.db`drop trigger reject_starter_role on roles`;
      await fixture.db`drop function reject_starter_role()`;
    }
  });
});
