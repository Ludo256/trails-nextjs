import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { updateOrganization } from "@/app/actions/organizations";
import { LocaleProvider } from "@/app/components/locale-provider";
import { RemoveMemberForm } from "@/app/components/organization-forms";
import { translations } from "@/src/lib/translations";
import type { OrganizationActionState } from "@/src/services/organizations";

vi.mock("@/app/actions/organizations", () => ({ updateOrganization: vi.fn() }));

beforeEach(() => {
  vi.mocked(updateOrganization).mockReset();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value(this: HTMLDialogElement) { this.removeAttribute("open"); },
  });
});

describe("RemoveMemberForm", () => {
  test.each(["en", "fr"] as const)("confirms the selected member in %s and submits the correct action", async (locale) => {
    vi.mocked(updateOrganization).mockResolvedValue({ status: "success" });
    const text = translations[locale];
    render(<LocaleProvider locale={locale}><RemoveMemberForm tenantId="tenant" userId="user" name="Alex" /></LocaleProvider>);

    fireEvent.click(screen.getByRole("button", { name: `${text.removeMember}: Alex` }));
    const dialog = screen.getByRole("dialog", { name: text.removeMember });
    expect(dialog).toHaveAccessibleDescription(text.confirmRemoveMember);
    expect(within(dialog).getByText("Alex")).toBeInTheDocument();
    expect(updateOrganization).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: text.removeMember }));
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    const data = vi.mocked(updateOrganization).mock.lastCall?.[1];
    expect(data?.get("kind")).toBe("remove");
    expect(data?.get("tenantId")).toBe("tenant");
    expect(data?.get("userId")).toBe("user");
    expect(screen.getByRole("status")).toHaveTextContent(text.organizationSaved);
  });

  test("cancel, close, Escape, and backdrop dismiss without removing the member", () => {
    const text = translations.en;
    render(<RemoveMemberForm tenantId="tenant" userId="user" name="Alex" />);
    const open = () => fireEvent.click(screen.getByRole("button", { name: `${text.removeMember}: Alex` }));

    open();
    let dialog = screen.getByRole("dialog", { name: text.removeMember });
    fireEvent.click(within(dialog).getByRole("button", { name: text.cancel }));
    expect(dialog).not.toHaveAttribute("open");
    open();
    dialog = screen.getByRole("dialog", { name: text.removeMember });
    fireEvent.click(within(dialog).getByRole("button", { name: text.close }));
    expect(dialog).not.toHaveAttribute("open");
    open();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).not.toHaveAttribute("open");
    open();
    fireEvent.click(dialog);
    expect(dialog).not.toHaveAttribute("open");
    expect(updateOrganization).not.toHaveBeenCalled();
  });

  test("keeps the dialog open and prevents dismissal while removal is pending", async () => {
    let resolve!: (value: OrganizationActionState) => void;
    vi.mocked(updateOrganization).mockReturnValue(new Promise((done) => { resolve = done; }));
    const text = translations.en;
    render(<RemoveMemberForm tenantId="tenant" userId="user" name="Alex" />);
    fireEvent.click(screen.getByRole("button", { name: `${text.removeMember}: Alex` }));
    const dialog = screen.getByRole("dialog", { name: text.removeMember });
    fireEvent.click(within(dialog).getByRole("button", { name: text.removeMember }));

    expect(within(dialog).getByRole("button", { name: text.saving })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: text.cancel })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: text.close })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent.click(dialog);
    expect(dialog).toHaveAttribute("open");
    await act(async () => resolve({ status: "success" }));
    expect(dialog).not.toHaveAttribute("open");
  });

  test("displays failures in the modal and allows retry", async () => {
    vi.mocked(updateOrganization).mockResolvedValueOnce({ status: "forbidden" }).mockResolvedValueOnce({ status: "success" });
    const text = translations.en;
    render(<RemoveMemberForm tenantId="tenant" userId="user" name="Alex" />);
    fireEvent.click(screen.getByRole("button", { name: `${text.removeMember}: Alex` }));
    const dialog = screen.getByRole("dialog", { name: text.removeMember });
    fireEvent.click(within(dialog).getByRole("button", { name: text.removeMember }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(text.organizationForbidden);
    expect(dialog).toHaveAttribute("open");
    fireEvent.click(within(dialog).getByRole("button", { name: text.removeMember }));
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    expect(updateOrganization).toHaveBeenCalledTimes(2);
  });
});
