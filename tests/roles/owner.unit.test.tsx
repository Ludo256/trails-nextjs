import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { CustomRoles } from "@/app/components/custom-roles";
import { LocaleProvider } from "@/app/components/locale-provider";
import { locales, translations } from "@/src/lib/translations";
import { permissionGroups } from "@/src/lib/role-permissions";

vi.mock("@/app/actions/organizations", () => ({ updateCustomRole: vi.fn() }));

describe("owner system role", () => {
  test.each(locales)("shows translated names and all permissions read-only in %s", (locale) => {
    render(<LocaleProvider locale={locale}>
      <CustomRoles tenantId="tenant" languages={["en"]} roles={[]} />
    </LocaleProvider>);

    const text = translations[locale];
    const owner = within(screen.getByRole("region", { name: text.owner }));
    for (const language of locales) expect(owner.getByText(translations[language].owner, { selector: "dd" })).toBeInTheDocument();
    expect(owner.getByText(text.ownerRoleDescription)).toBeInTheDocument();
    expect(owner.getByText(text.reportPermissionsFuture)).toBeInTheDocument();
    expect(owner.queryByRole("button")).not.toBeInTheDocument();
    expect(owner.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(owner.getAllByText(`${text.permissionRead}, ${text.permissionCreate}, ${text.permissionUpdate}, ${text.permissionDelete}`)).toHaveLength(permissionGroups.length);
    expect(owner.getByText(`${text.permissionAssignRoles}, ${text.permissionManageRoles}`)).toBeInTheDocument();
    expect(owner.getByText(text.permissionManageMembers)).toBeInTheDocument();
    expect(owner.getByText(text.permissionRead, { selector: "dd" })).toBeInTheDocument();
  });

  test.each(locales)("shows role assignment as a separate permission in %s", (locale) => {
    const text = translations[locale];
    render(<LocaleProvider locale={locale}><CustomRoles tenantId="tenant" languages={["en"]} roles={[]} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("button", { name: text.roleAdd }));
    const checkbox = screen.getByRole("checkbox", { name: text.permissionAssignRoles });
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toHaveAttribute("name", "permissions");
    expect(checkbox).toHaveAttribute("value", "roles_assign");
    expect(screen.getByText(text.permissionAssignRolesHint)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: text.permissionManageRoles })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: text.permissionManageMembers })).not.toBeChecked();
    expect(screen.getByText(text.permissionManageRolesHint)).toBeInTheDocument();
    expect(screen.getByText(text.permissionManageMembersHint)).toBeInTheDocument();
  });
});
