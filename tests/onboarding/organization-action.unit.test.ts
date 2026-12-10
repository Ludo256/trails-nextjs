import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  revalidatePath: vi.fn(),
  createOrganization: vi.fn(),
  acceptInvitation: vi.fn(),
}));

vi.mock("@/src/lib/auth-guard", () => ({ requireSession: mocks.requireSession }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/src/services/organizations", () => ({
  createOrganization: mocks.createOrganization,
  acceptInvitation: mocks.acceptInvitation,
}));

import { completeOnboarding, createOnboardingOrganization } from "@/app/actions/organizations";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireSession.mockResolvedValue({ user: { id: "owner" } });
});

describe("onboarding actions", () => {
  test("returns the created organization and revalidates the dashboard", async () => {
    const result = { status: "success", organizationId: "new-organization" };
    mocks.createOrganization.mockResolvedValue(result);
    const form = new FormData();
    form.set("name", "Mountain");
    form.append("languages", "fr");
    expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual(result);
    expect(mocks.createOrganization).toHaveBeenCalledWith("owner", "Mountain", ["fr"]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  test("rejects non-text language values", async () => {
    const form = new FormData();
    form.set("name", "Mountain");
    form.set("languages", new File(["en"], "language.txt"));
    expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "invalidLanguages" });
    expect(mocks.createOrganization).not.toHaveBeenCalled();
  });

  test("returns validation and service errors without revalidating", async () => {
    const form = new FormData();
    expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "invalid" });
    form.set("name", " ");
    mocks.createOrganization.mockResolvedValue({ status: "invalid" });
    expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "invalid" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.createOrganization.mockRejectedValue(new Error("database failure"));
      expect(await createOnboardingOrganization({ status: "idle" }, form)).toEqual({ status: "error" });
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("continues accepting invitations", async () => {
    mocks.acceptInvitation.mockResolvedValue({ status: "success" });
    const form = new FormData();
    form.set("kind", "accept");
    form.set("invitation", "token");
    expect(await completeOnboarding({ status: "idle" }, form)).toEqual({ status: "success" });
    expect(mocks.acceptInvitation).toHaveBeenCalledWith("owner", "token");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
  });
});
