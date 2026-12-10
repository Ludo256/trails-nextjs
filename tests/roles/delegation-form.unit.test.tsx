import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { EditMemberRoleForm, InviteMemberForm } from "@/app/components/organization-forms";
import type { Select } from "@/app/components/select";
import type { CustomRole } from "@/src/services/organizations";
import { permissionKeys, type Permissions } from "@/src/lib/role-permissions";
import { translations } from "@/src/lib/translations";

vi.mock("@/app/actions/organizations", () => ({ updateOrganization: vi.fn() }));
vi.mock("@/app/components/select", () => ({
  Select: ({ name, options, defaultValue, "aria-label": label }: ComponentProps<typeof Select>) =>
    <select name={name} defaultValue={defaultValue} aria-label={label}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>,
}));

const none = Object.fromEntries(permissionKeys.map((key) => [key, false])) as Permissions;
const actor = { ...none, roles_assign: true, trails_create: true };
const allowed: CustomRole = { ...none, trails_create: true, id: "allowed", en: "Allowed", fr: null };
const elevated: CustomRole = { ...none, trails_delete: true, id: "elevated", en: "Elevated", fr: null };

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
});

describe("grantable role choices", () => {
  test("invitations show only roles whose permissions the actor holds", () => {
    render(<InviteMemberForm tenantId="tenant" roles={[allowed, elevated]} canAssignRoles permissions={actor} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    expect(screen.getByRole("option", { name: "Allowed" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Elevated" })).not.toBeInTheDocument();
  });

  test("member assignment retains the existing role but excludes other ungrantable roles", () => {
    const other = { ...elevated, id: "other", en: "Other elevated" };
    render(<EditMemberRoleForm tenantId="tenant" userId="member" name="Member" roleId="elevated"
      roles={[allowed, elevated, other]} permissions={actor} />);
    expect(screen.getByRole("combobox")).toHaveValue("elevated");
    expect(screen.getByRole("option", { name: "Allowed" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Elevated" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Other elevated" })).not.toBeInTheDocument();
  });
});
