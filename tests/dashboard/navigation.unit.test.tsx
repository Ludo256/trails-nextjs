import { render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import DashboardPage from "@/app/dashboard/page";
import { permissionKeys, type Permissions } from "@/src/lib/role-permissions";

const mocks = vi.hoisted(() => ({
  getOrganizationView: vi.fn(),
  getTrails: vi.fn(),
  getTrailConditionUpdateData: vi.fn(),
  notFound: vi.fn(() => { throw new Error("not found"); }),
  redirect: vi.fn((url: string) => { throw new Error(`redirect:${url}`); }),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@/src/lib/auth-guard", () => ({ getSession: async () => ({ user: { id: "user", name: "User" } }) }));
vi.mock("@/src/lib/user-preferences", () => ({ getCurrentDisplayLanguage: async () => "en" }));
vi.mock("@/src/services/organizations", () => ({ hasOrganization: async () => true, getOrganizationView: mocks.getOrganizationView }));
vi.mock("@/src/services/trails/trails", () => ({ getTrails: mocks.getTrails }));
vi.mock("@/src/services/trails/trail-condition-updates", () => ({ getTrailConditionUpdateData: mocks.getTrailConditionUpdateData }));
vi.mock("@/src/services/displays/displays", () => ({ getDisplays: vi.fn() }));
vi.mock("@/app/components/user-preferences-menu", () => ({ UserPreferencesMenu: () => null }));
vi.mock("@/app/components/organization-forms", () => ({
  EditMemberRoleForm: () => null, InviteMemberForm: () => null, LanguagesForm: () => null,
  PendingInvitations: () => null, RemoveMemberForm: () => null,
}));
vi.mock("@/app/components/onboarding-forms", () => ({ PendingInvitationAcceptance: () => null }));
vi.mock("@/app/components/trail-forms", () => ({ TrailModule: () => <div>Trail management</div> }));
vi.mock("@/app/components/trail-condition-reports", () => ({ TrailConditionUpdates: () => <div>Condition updates</div> }));
vi.mock("@/app/components/report-options", () => ({ ReportOptions: () => <div>Option management</div> }));
vi.mock("@/app/components/custom-roles", () => ({ CustomRoles: () => null }));
vi.mock("@/app/components/display-forms", () => ({ DisplayModule: () => null }));

type SearchParams = Record<string, string | string[] | undefined>;

async function dashboard(params: SearchParams) {
  const searchParams = Promise.resolve(params);
  const page = DashboardPage({ searchParams, params: Promise.resolve({}) });
  const child = page.props.children as ReactElement<{ searchParams: Promise<SearchParams> }, (props: { searchParams: Promise<SearchParams> }) => Promise<ReactElement>>;
  return child.type(child.props);
}

function setPermissions(enabled: (keyof Permissions)[]) {
  const permissions = Object.fromEntries(permissionKeys.map((key) => [key, enabled.includes(key)])) as Permissions;
  mocks.getOrganizationView.mockResolvedValue({
    invalidSelection: false,
    organizations: [{ id: "tenant", name: "Tenant" }],
    selected: {
      id: "tenant", name: "Tenant", languages: ["en"], permissions, members: [], roles: [], invitations: [],
      isOwner: false, trailOptions: [], trailOptionPageSize: 25, trailOptionPageCount: 1,
      trailOptionTotal: 0, trailOptionCounts: { status: 0, condition: 0 },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setPermissions(["trails_read", "trail_condition_updates_read", "trail_statuses_read", "trail_condition_tags_read", "displays_read"]);
  mocks.getTrails.mockResolvedValue({ status: "success", trails: [] });
  mocks.getTrailConditionUpdateData.mockResolvedValue({ invalidSelection: false, accessDenied: false });
});

describe("dashboard modules", () => {
  test("groups the three trail sections and shows the new modules in the rail", async () => {
    render(await dashboard({ module: "trails" }));
    const rail = within(screen.getByRole("navigation", { name: "Workspace modules" }));
    expect(rail.getByRole("link", { name: "Access points" })).toHaveAttribute("href", "/dashboard?module=access-points&organization=tenant");
    expect(rail.getByRole("link", { name: "Roads" })).toHaveAttribute("href", "/dashboard?module=roads&organization=tenant");
    expect(rail.queryByRole("link", { name: "Trail Condition Reports" })).not.toBeInTheDocument();
    const tabs = within(screen.getByRole("navigation", { name: "Trail sections" }));
    expect(tabs.getByRole("link", { name: "Trails" })).toHaveAttribute("aria-current", "page");
    expect(tabs.getByRole("link", { name: "Trail Condition Reports" })).toHaveAttribute("href", "/dashboard?module=trails&organization=tenant&section=conditions-reports");
    expect(tabs.getByRole("link", { name: "Report options" })).toBeInTheDocument();
    expect(screen.getByText("Trail management")).toBeInTheDocument();
  });

  test.each(["access-points", "roads"])("%s has a landing page without hiding permitted modules", async (module) => {
    render(await dashboard({ module }));
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    const rail = within(screen.getByRole("navigation", { name: "Workspace modules" }));
    expect(rail.getByRole("link", { name: "Trails" })).toBeInTheDocument();
    expect(rail.getByRole("link", { name: "Displays" })).toBeInTheDocument();
  });

  test.each([
    [{ module: "conditions-reports", trail: "00000000-0000-0000-0000-000000000001" }, "Condition updates"],
    [{ module: "organization", section: "report-options", optionType: "status", q: "open", page: "2" }, "Option management"],
  ])("keeps legacy trail links working", async (params, content) => {
    render(await dashboard(params));
    expect(screen.getByText(content)).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Workspace modules" })).getByRole("link", { name: "Trails" })).toHaveAttribute("aria-current", "page");
    if (content === "Option management") {
      expect(mocks.getOrganizationView).toHaveBeenCalledWith("user", undefined, { type: "status", query: "open", missingTranslations: false, page: 2 });
    }
  });

  test("permits options-only users to enter Trails and rejects unauthorized sections", async () => {
    setPermissions(["trail_statuses_read"]);
    await expect(dashboard({ module: "trails" })).rejects.toThrow("redirect:/dashboard?module=trails&organization=tenant&section=report-options");
    await expect(dashboard({ module: "trails", section: "conditions-reports" })).rejects.toThrow("not found");
    await expect(dashboard({ module: "trails", section: "report-options" })).rejects.toThrow("optionType=status");
    render(await dashboard({ module: "trails", section: "report-options", optionType: "status" }));
    const tabs = within(screen.getByRole("navigation", { name: "Trail sections" }));
    expect(tabs.getAllByRole("link")).toHaveLength(1);
    expect(tabs.getByRole("link", { name: "Report options" })).toHaveAttribute("aria-current", "page");
  });

  test("preserves report option filters when switching organizations", async () => {
    const view = await mocks.getOrganizationView();
    view.organizations.push({ id: "other", name: "Other" });
    render(await dashboard({ module: "trails", section: "report-options", optionType: "status", q: "open", missing: "1", page: "2" }));
    expect(screen.getByRole("link", { name: "Other" })).toHaveAttribute(
      "href", "/dashboard?module=trails&organization=other&section=report-options&optionType=status&q=open&missing=1&page=2",
    );
  });
});
