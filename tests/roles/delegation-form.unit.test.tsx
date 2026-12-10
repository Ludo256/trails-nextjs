import type { ComponentProps } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { EditMemberRoleForm, InviteMemberForm } from "@/app/components/organization-forms";
import { updateOrganization } from "@/app/actions/organizations";
import { LocaleProvider } from "@/app/components/locale-provider";
import { ToastProvider } from "@/app/components/toast";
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
  vi.mocked(updateOrganization).mockReset();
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
    render(<ToastProvider><EditMemberRoleForm tenantId="tenant" userId="member" name="Member" roleId="elevated"
      roles={[allowed, elevated, other]} permissions={actor} /></ToastProvider>);
    expect(screen.getByRole("combobox")).toHaveValue("elevated");
    expect(screen.getByRole("option", { name: "Allowed" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Elevated" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Other elevated" })).not.toBeInTheDocument();
  });
});

describe("member role feedback", () => {
  test.each(["en", "fr"] as const)("shows each successful save as a localized toast in %s", async (locale) => {
    vi.mocked(updateOrganization).mockResolvedValue({ status: "success" });
    const text = translations[locale];
    render(<LocaleProvider locale={locale}><ToastProvider>
      <EditMemberRoleForm tenantId="tenant" userId="member" name="Member" roleId="allowed"
        roles={[allowed]} permissions={actor} />
    </ToastProvider></LocaleProvider>);

    const form = screen.getByRole("button", { name: text.saveRole }).closest("form")!;
    fireEvent.click(screen.getByRole("button", { name: text.saveRole }));
    expect(await screen.findByRole("status")).toHaveTextContent(text.organizationSaved);
    expect(within(form).queryByText(text.organizationSaved)).not.toBeInTheDocument();
    const data = vi.mocked(updateOrganization).mock.lastCall?.[1];
    expect(data?.get("kind")).toBe("role");
    expect(data?.get("userId")).toBe("member");
    expect(data?.get("roleId")).toBe("allowed");
    fireEvent.click(screen.getByRole("button", { name: text.saveRole }));
    await waitFor(() => expect(screen.getAllByRole("status")).toHaveLength(2));
  });

  test.each(["invalid", "forbidden", "error"] as const)("shows %s save failures in an error toast", async (status) => {
    vi.mocked(updateOrganization).mockResolvedValue({ status });
    render(<ToastProvider><EditMemberRoleForm tenantId="tenant" userId="member" name="Member"
      roleId="allowed" roles={[allowed]} permissions={actor} /></ToastProvider>);
    const form = screen.getByRole("button", { name: translations.en.saveRole }).closest("form")!;
    fireEvent.click(screen.getByRole("button", { name: translations.en.saveRole }));
    const alert = await screen.findByRole("alert");
    const message = {
      invalid: translations.en.organizationInvalid,
      forbidden: translations.en.organizationForbidden,
      error: translations.en.organizationError,
    }[status];
    expect(alert).toHaveTextContent(message);
    expect(alert.parentElement).toHaveClass("bg-red-50");
    expect(within(form).queryByRole("alert")).not.toBeInTheDocument();
  });
});
