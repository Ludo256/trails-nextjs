import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { CreateOrganizationForm, AcceptInvitationForm } from "@/app/components/onboarding-forms";
import { LocaleProvider } from "@/app/components/locale-provider";
import { locales, translations } from "@/src/lib/translations";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  accept: vi.fn(),
  decline: vi.fn(),
  details: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/app/actions/organizations", () => ({
  createOnboardingOrganization: mocks.create,
  completeOnboarding: mocks.accept,
  declineOnboardingInvitation: mocks.decline,
  invitationDetails: mocks.details,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

describe("organization onboarding", () => {
  test.each(locales)("shows language choices and reassurance in %s", (locale) => {
    const text = translations[locale];
    render(<LocaleProvider locale={locale}><CreateOrganizationForm /></LocaleProvider>);
    expect(screen.getByRole("group", { name: text.onboardingLanguages })).toHaveAccessibleDescription(text.onboardingLanguagesHint);
    expect(screen.getByRole("checkbox", { name: text.english })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: text.french })).toBeChecked();
  });

  test("submits selected languages and preserves choices on a validation error", async () => {
    mocks.create.mockResolvedValue({ status: "invalidLanguages" });
    render(<CreateOrganizationForm />);
    fireEvent.change(screen.getByLabelText(translations.en.organizationName), { target: { value: "Mountain" } });
    fireEvent.click(screen.getByRole("checkbox", { name: translations.en.english }));
    fireEvent.click(screen.getByRole("checkbox", { name: translations.en.french }));
    fireEvent.submit(screen.getByRole("button", { name: translations.en.createOrganization }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent(translations.en.onboardingLanguagesInvalid);
    expect(mocks.create.mock.calls[0][1].getAll("languages")).toEqual([]);
    expect(screen.getByLabelText(translations.en.organizationName)).toHaveValue("Mountain");
    expect(screen.getByRole("checkbox", { name: translations.en.english })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: translations.en.french })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: translations.en.french }));
    fireEvent.submit(screen.getByRole("button", { name: translations.en.createOrganization }).closest("form")!);
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(mocks.create.mock.calls[1][1].getAll("languages")).toEqual(["fr"]);
  });

  test("opens the newly created organization and clears the pending invitation", async () => {
    sessionStorage.setItem("trails-invitation", "pending");
    mocks.create.mockResolvedValue({ status: "success", organizationId: "new-organization" });
    const changed = vi.fn();
    window.addEventListener("trails-invitation-change", changed);
    try {
      render(<CreateOrganizationForm />);
      fireEvent.change(screen.getByLabelText(translations.en.organizationName), { target: { value: "Mountain" } });
      fireEvent.submit(screen.getByRole("button", { name: translations.en.createOrganization }).closest("form")!);
      await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(
        "/dashboard?module=organization&organization=new-organization",
      ));
      expect(sessionStorage.getItem("trails-invitation")).toBeNull();
      expect(changed).toHaveBeenCalledOnce();
      expect(screen.queryByText(translations.en.onboardingDone)).not.toBeInTheDocument();
    } finally {
      window.removeEventListener("trails-invitation-change", changed);
    }
  });

  test.each(["invalid", "error"] as const)("shows %s without navigating or clearing an invitation", async (status) => {
    sessionStorage.setItem("trails-invitation", "pending");
    mocks.create.mockResolvedValue({ status });
    render(<CreateOrganizationForm />);
    fireEvent.change(screen.getByLabelText(translations.en.organizationName), { target: { value: "Mountain" } });
    fireEvent.submit(screen.getByRole("button", { name: translations.en.createOrganization }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      status === "invalid" ? translations.en.organizationInvalid : translations.en.organizationError,
    );
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("trails-invitation")).toBe("pending");
  });

  test("invitation acceptance keeps its existing success feedback", async () => {
    sessionStorage.setItem("trails-invitation", "pending");
    mocks.accept.mockResolvedValue({ status: "success" });
    render(<AcceptInvitationForm />);
    fireEvent.submit(screen.getByRole("button", { name: translations.en.acceptInvitation }).closest("form")!);
    expect(await screen.findByRole("status")).toHaveTextContent(translations.en.onboardingDone);
    expect(screen.getByRole("link", { name: translations.en.openDashboard })).toHaveAttribute("href", "/dashboard?module=organization");
    expect(mocks.replace).not.toHaveBeenCalled();
    await waitFor(() => expect(sessionStorage.getItem("trails-invitation")).toBeNull());
  });

  test("identifies the organization and allows declining a pending invitation", async () => {
    const token = "a".repeat(43);
    sessionStorage.setItem("trails-invitation", token);
    mocks.details.mockResolvedValue({ status: "pending", organizationName: "Mountain club" });
    mocks.decline.mockResolvedValue({ status: "success" });
    render(<AcceptInvitationForm />);
    expect(await screen.findByText(/Mountain club/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: translations.en.declineInvitation }));
    expect(await screen.findByText(translations.en.invitationDeclined)).toBeInTheDocument();
    expect(mocks.decline.mock.calls[0][1].get("invitation")).toBe(token);
    await waitFor(() => expect(sessionStorage.getItem("trails-invitation")).toBeNull());
  });
});
