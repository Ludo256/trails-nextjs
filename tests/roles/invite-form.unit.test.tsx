import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { InviteMemberForm } from "@/app/components/organization-forms";
import { LocaleProvider } from "@/app/components/locale-provider";
import { locales, translations } from "@/src/lib/translations";
import { permissionKeys, type Permissions } from "@/src/lib/role-permissions";

const permissions = Object.fromEntries(permissionKeys.map((key) => [key, false])) as Permissions;
const mocks = vi.hoisted(() => ({ updateOrganization: vi.fn() }));

vi.mock("@/app/actions/organizations", () => ({ updateOrganization: mocks.updateOrganization }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) { this.removeAttribute("open"); },
  });
});

describe("invitation modal", () => {
  test.each(locales)("opens and closes with localized labels in %s", (locale) => {
    const text = translations[locale];
    render(<LocaleProvider locale={locale}>
      <InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />
    </LocaleProvider>);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: text.addMember }));
    const dialog = screen.getByRole("dialog", { name: text.inviteMember });
    expect(dialog).toHaveAccessibleDescription(text.invitationHint);
    fireEvent.click(within(dialog).getByRole("button", { name: text.close }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("hides role selection and submits no role without assignment permission", () => {
    const { container } = render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    expect(screen.queryByLabelText(translations.en.role)).not.toBeInTheDocument();
    const form = container.querySelector("form");
    if (!form) throw new Error("Missing invitation form");
    expect(new FormData(form).get("roleId")).toBe("");
  });

  test("shows role selection when assignment is permitted", () => {
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    expect(screen.getByRole("combobox", { name: translations.en.role })).toBeInTheDocument();
  });

  test("opens role options inside the dialog and submits the selected role", async () => {
    const role = { ...permissions, id: "role", en: "Staff", fr: "Personnel" };
    Element.prototype.scrollIntoView = vi.fn();
    render(<InviteMemberForm tenantId="tenant" roles={[role]} canAssignRoles permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(screen.getByRole("combobox", { name: translations.en.role }), { key: "ArrowDown" });
    const option = await within(dialog).findByRole("option", { name: "Staff" });
    fireEvent.click(option);
    const form = dialog.querySelector("form");
    if (!form) throw new Error("Missing invitation form");
    expect(new FormData(form).get("roleId")).toBe("role");
  });

  test("shows and preserves the generated link after closing and reopening", async () => {
    const url = "https://example.test/invite#token";
    mocks.updateOrganization.mockResolvedValue({ status: "success", invitationUrl: url });
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    fireEvent.change(screen.getByLabelText(translations.en.email), { target: { value: "member@example.test" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);
    const link = await screen.findByLabelText(translations.en.invitationCreated);
    expect(link).toHaveValue(url);
    const data = mocks.updateOrganization.mock.calls[0][1] as FormData;
    expect([data.get("kind"), data.get("tenantId"), data.get("email"), data.get("roleId")])
      .toEqual(["invite", "tenant", "member@example.test", ""]);
    fireEvent.click(screen.getByRole("button", { name: translations.en.close }));
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    expect(screen.getByLabelText(translations.en.invitationCreated)).toHaveValue(url);
  });

  test("keeps the modal open while an invitation is being created", async () => {
    let finish!: (value: { status: "error" }) => void;
    mocks.updateOrganization.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    fireEvent.change(screen.getByLabelText(translations.en.email), { target: { value: "member@example.test" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);
    await screen.findByRole("button", { name: translations.en.saving });
    expect(screen.getByRole("button", { name: translations.en.close })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: translations.en.close }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    finish({ status: "error" });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(translations.en.organizationError));
  });
});
