import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { InviteMemberForm } from "@/app/components/organization-forms";
import { translations } from "@/src/lib/translations";
import { permissionKeys, type Permissions } from "@/src/lib/role-permissions";

const permissions = Object.fromEntries(permissionKeys.map((key) => [key, false])) as Permissions;

vi.mock("@/app/actions/organizations", () => ({ updateOrganization: vi.fn() }));

describe("invitation role choice", () => {
  test("hides role selection and submits no role without assignment permission", () => {
    const { container } = render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    expect(screen.queryByLabelText(translations.en.role)).not.toBeInTheDocument();
    const form = container.querySelector("form");
    if (!form) throw new Error("Missing invitation form");
    expect(new FormData(form).get("roleId")).toBe("");
  });

  test("shows role selection when assignment is permitted", () => {
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles permissions={permissions} />);
    expect(screen.getByRole("combobox", { name: translations.en.role })).toBeInTheDocument();
  });
});
