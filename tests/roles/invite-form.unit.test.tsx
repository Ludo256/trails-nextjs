import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { InviteMemberForm, PendingInvitations } from "@/app/components/organization-forms";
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
    mocks.updateOrganization.mockResolvedValue({ status: "success", invitationLinks: [{ email: "member@example.test", url }] });
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    fireEvent.change(screen.getByLabelText(translations.en.invitationEmails, { exact: false }), { target: { value: "member@example.test" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);
    const link = await screen.findByLabelText("member@example.test");
    expect(link).toHaveValue(url);
    const data = mocks.updateOrganization.mock.calls[0][1] as FormData;
    expect([data.get("kind"), data.get("tenantId"), data.get("email"), data.get("roleId")])
      .toEqual(["invite", "tenant", "member@example.test", ""]);
    fireEvent.click(screen.getByRole("button", { name: translations.en.close }));
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    expect(screen.getByLabelText("member@example.test")).toHaveValue(url);
  });

  test("keeps the modal open while an invitation is being created", async () => {
    let finish!: (value: { status: "error" }) => void;
    mocks.updateOrganization.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    fireEvent.change(screen.getByLabelText(translations.en.invitationEmails, { exact: false }), { target: { value: "member@example.test" } });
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

  test("explains that no invitation was created for an existing member", async () => {
    mocks.updateOrganization.mockResolvedValue({ status: "alreadyMember" });
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    fireEvent.change(screen.getByLabelText(translations.en.invitationEmails, { exact: false }), { target: { value: "member@example.test" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(translations.en.invitationAlreadyMember);
  });

  test("copies a newly created link and confirms manual sharing", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mocks.updateOrganization.mockResolvedValue({ status: "success", invitationLinks: [{ email: "member@example.test", url: "https://example.test/invite#invite=token" }] });
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    fireEvent.change(screen.getByLabelText(translations.en.invitationEmails, { exact: false }), { target: { value: "member@example.test" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);
    fireEvent.click(await screen.findByRole("button", { name: `${translations.en.copyInvitation}: member@example.test` }));
    await screen.findByText(translations.en.invitationCopied);
    expect(writeText).toHaveBeenCalledWith("https://example.test/invite#invite=token");
    expect(screen.getByText(translations.en.invitationNotSent)).toBeInTheDocument();
  });

  test("shows each generated link with its recipient and copies the selected link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mocks.updateOrganization.mockResolvedValue({ status: "success", invitationLinks: [
      { email: "one@example.test", url: "https://example.test/invite#one" },
      { email: "two@example.test", url: "https://example.test/invite#two" },
    ] });
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    const input = screen.getByLabelText(translations.en.invitationEmails, { exact: false });
    fireEvent.change(input, { target: { value: "one@example.test,\ntwo@example.test" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);
    expect(await screen.findByLabelText("one@example.test")).toHaveValue("https://example.test/invite#one");
    expect(screen.getByLabelText("two@example.test")).toHaveValue("https://example.test/invite#two");
    expect(input).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: `${translations.en.copyInvitation}: two@example.test` }));
    await screen.findByText(translations.en.invitationCopied);
    expect(writeText).toHaveBeenCalledWith("https://example.test/invite#two");
    expect(mocks.updateOrganization.mock.calls[0][1].get("email")).toBe("one@example.test,\ntwo@example.test");
  });

  test("preserves the entered addresses and displays email validation errors", async () => {
    mocks.updateOrganization.mockResolvedValue({ status: "invalid", emailError: true });
    render(<InviteMemberForm tenantId="tenant" roles={[]} canAssignRoles={false} permissions={permissions} />);
    fireEvent.click(screen.getByRole("button", { name: translations.en.addMember }));
    const input = screen.getByLabelText(translations.en.invitationEmails, { exact: false });
    fireEvent.change(input, { target: { value: "one@example.test, invalid" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.inviteMember }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent(translations.en.invitationEmailsInvalid);
    expect(input).toHaveValue("one@example.test, invalid");
  });

  test.each(locales)("shows pending and expired invitations and confirms revocation in %s", async (locale) => {
    const text = translations[locale];
    mocks.updateOrganization.mockResolvedValue({ status: "success" });
    render(<LocaleProvider locale={locale}><PendingInvitations tenantId="tenant" invitations={[
      { id: "one", email: "a@example.test", createdAt: new Date("2026-01-01T00:00:00Z"), expiresAt: new Date("2026-01-08T00:00:00Z"), expired: false, copyable: true },
      { id: "two", email: "b@example.test", createdAt: null, expiresAt: new Date("2026-01-08T00:00:00Z"), expired: true, copyable: false },
    ]} /></LocaleProvider>);
    expect(screen.getByText(`a@example.test · ${text.invitationPending}`)).toBeInTheDocument();
    fireEvent.click(screen.getByText(`b@example.test · ${text.invitationExpired}`));
    const button = screen.getByRole("button", { name: `${text.revokeInvitation}: b@example.test` });
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: text.revokeInvitation });
    expect(dialog).toHaveAccessibleDescription(text.confirmRevokeInvitation);
    expect(within(dialog).getByText("b@example.test")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: text.cancel }));
    expect(dialog).not.toHaveAttribute("open");
    expect(mocks.updateOrganization).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.click(within(dialog).getByRole("button", { name: text.revokeInvitation }));
    expect(await screen.findByRole("status")).toHaveTextContent(`${text.invitationRevoked} b@example.test`);
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    const data = mocks.updateOrganization.mock.calls[0][1] as FormData;
    expect([data.get("kind"), data.get("tenantId"), data.get("invitationId")]).toEqual(["revokeInvitation", "tenant", "two"]);
    expect(button).toBeDisabled();
  });

  test("prevents dismissal during revocation and allows retry after failure", async () => {
    let finish!: (value: { status: "error" }) => void;
    mocks.updateOrganization.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce({ status: "success" });
    const text = translations.en;
    render(<PendingInvitations tenantId="tenant" invitations={[
      { id: "one", email: "a@example.test", createdAt: null, expiresAt: new Date("2026-01-08T00:00:00Z"), expired: false, copyable: false },
    ]} />);
    fireEvent.click(screen.getByText(`a@example.test · ${text.invitationPending}`));
    fireEvent.click(screen.getByRole("button", { name: `${text.revokeInvitation}: a@example.test` }));
    const dialog = screen.getByRole("dialog", { name: text.revokeInvitation });
    fireEvent.click(within(dialog).getByRole("button", { name: text.revokeInvitation }));
    expect(within(dialog).getByRole("button", { name: text.saving })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: text.cancel })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: text.close })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent.click(dialog);
    expect(dialog).toHaveAttribute("open");
    finish({ status: "error" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(text.organizationError);
    fireEvent.click(within(dialog).getByRole("button", { name: text.revokeInvitation }));
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    expect(mocks.updateOrganization).toHaveBeenCalledTimes(2);
  });

  test("dismisses revocation with close, Escape, or backdrop without submitting", () => {
    const text = translations.en;
    render(<PendingInvitations tenantId="tenant" invitations={[
      { id: "one", email: "a@example.test", createdAt: null, expiresAt: new Date("2026-01-08T00:00:00Z"), expired: false, copyable: false },
    ]} />);
    fireEvent.click(screen.getByText(`a@example.test · ${text.invitationPending}`));
    const button = screen.getByRole("button", { name: `${text.revokeInvitation}: a@example.test` });
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: text.revokeInvitation });
    fireEvent.click(within(dialog).getByRole("button", { name: text.close }));
    expect(dialog).not.toHaveAttribute("open");
    fireEvent.click(button);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).not.toHaveAttribute("open");
    fireEvent.click(button);
    fireEvent.click(dialog);
    expect(dialog).not.toHaveAttribute("open");
    expect(mocks.updateOrganization).not.toHaveBeenCalled();
  });

  test("copies a pending invitation link after retrieving it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mocks.updateOrganization.mockResolvedValue({ status: "success", invitationUrl: "https://example.test/invite#invite=token" });
    render(<PendingInvitations tenantId="tenant" invitations={[
      { id: "one", email: "a@example.test", createdAt: null, expiresAt: new Date("2026-01-08T00:00:00Z"), expired: false, copyable: true },
    ]} />);
    fireEvent.click(screen.getByText(/a@example.test · Pending/));
    fireEvent.click(screen.getByRole("button", { name: `${translations.en.copyInvitation}: a@example.test` }));
    expect(await screen.findByText(translations.en.invitationCopied)).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("https://example.test/invite#invite=token");
    expect(mocks.updateOrganization.mock.calls[0][1].get("kind")).toBe("copyInvitation");
  });

  test.each(locales)("discloses each invitation's details independently in %s", (locale) => {
    const text = translations[locale];
    render(<LocaleProvider locale={locale}>
      <PendingInvitations tenantId="tenant" invitations={[
        { id: "one", email: "a@example.test", createdAt: null, expiresAt: new Date("2026-01-08T00:00:00Z"), expired: false, copyable: false },
        { id: "two", email: "b@example.test", createdAt: null, expiresAt: new Date("2026-01-08T00:00:00Z"), expired: true, copyable: false },
      ]} />
    </LocaleProvider>);

    const first = screen.getByRole("button", { name: `a@example.test · ${text.invitationPending}` });
    const second = screen.getByRole("button", { name: `b@example.test · ${text.invitationExpired}` });
    const firstDetails = document.getElementById(first.getAttribute("aria-controls")!)!;
    const secondDetails = document.getElementById(second.getAttribute("aria-controls")!)!;
    expect(first).toBeVisible();
    expect(second).toBeVisible();
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(firstDetails).toHaveAttribute("aria-hidden", "true");
    expect(firstDetails).toHaveAttribute("inert");
    expect(firstDetails).toHaveClass("grid-rows-[0fr]", "opacity-0", "motion-reduce:transition-none");

    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(firstDetails).not.toHaveAttribute("inert");
    expect(firstDetails).toHaveAttribute("aria-hidden", "false");
    expect(firstDetails).toHaveClass("grid-rows-[1fr]", "opacity-100");
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(within(firstDetails).getByText(text.invitationLinkUnavailable)).toBeVisible();
    expect(within(firstDetails).getByText(`${text.invitationLastSent}: ${text.invitationNeverSent}`)).toBeVisible();
    expect(within(firstDetails).getByRole("button", { name: `${text.revokeInvitation}: a@example.test` })).toBeVisible();

    fireEvent.click(second);
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(within(secondDetails).queryByRole("button", { name: `${text.copyInvitation}: b@example.test` })).not.toBeInTheDocument();
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(firstDetails).toHaveAttribute("inert");
    expect(second).toHaveAttribute("aria-expanded", "true");
  });

});
