import { NavRailList } from "../components/nav-rail-list";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getSession } from "@/src/lib/auth-guard";
import { getCurrentDisplayLanguage } from "@/src/lib/user-preferences";
import { translations } from "@/src/lib/translations";
import {
  getOrganizationView,
  hasOrganization,
} from "@/src/services/organizations";
import { UserPreferencesMenu } from "../components/user-preferences-menu";
import { EditMemberRoleForm, InviteMemberForm, LanguagesForm, PendingInvitations, RemoveMemberForm } from "../components/organization-forms";
import { PendingInvitationAcceptance } from "../components/onboarding-forms";
import { getTrails } from "@/src/services/trails/trails";
import { TrailModule } from "../components/trail-forms";
import { ReportOptions } from "../components/report-options";
import { CustomRoles } from "../components/custom-roles";
import { TrailConditionUpdates } from "../components/trail-condition-reports";
import type { TrailOptionSelection } from "@/src/services/trails/trail-options";
import { getTrailConditionUpdateData } from "@/src/services/trails/trail-condition-updates";
import { getDisplays } from "@/src/services/displays/displays";
import { DisplayModule } from "../components/display-forms";

export const metadata: Metadata = { title: "Dashboard | Trails" };

const modules: {
  id: string;
  name: keyof typeof translations.en;
  description: keyof typeof translations.en;
  icon: ReactNode;
}[] = [
  {
    id: "trails",
    name: "trails",
    description: "trailsDescription",
    icon: (
      <>
        <path d="m3 19 6-10 4 6 2-3 6 7H3Z" />
        <path d="m8 19 2-3" />
        <circle cx="17" cy="6" r="2" />
      </>
    ),
  },
  {
    id: "access-points",
    name: "accessPoints",
    description: "accessPointsDescription",
    icon: (
      <>
        <path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" />
        <path d="M10 13V6h3a2.5 2.5 0 0 1 0 5h-3" />
      </>
    ),
  },
  {
    id: "roads",
    name: "roads",
    description: "roadsDescription",
    icon: (
      <>
        <path d="M7 3 3 21M17 3l4 18M12 3v3M12 10v4M12 18v3" />
      </>
    ),
  },
  {
    id: "timeline",
    name: "timeline",
    description: "timelineDescription",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
  },
  {
    id: "displays",
    name: "displays",
    description: "displaysDescription",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="14" rx="2" />
        <path d="M8 21h8M12 18v3M7 8h4v6H7zM14 8h3M14 11h3M14 14h3" />
      </>
    ),
  },
  {
    id: "organization",
    name: "organization",
    description: "organizationDescription",
    icon: (
      <>
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h.01M15 9h.01M9 12h.01M15 12h.01" />
      </>
    ),
  },
];

function ModuleIcon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {children}
    </svg>
  );
}

type OrganizationSection = "members" | "languages" | "roles";
type TrailSection = "trails" | "conditions-reports" | "report-options";

function organizationHref(
  tenantId: string,
  section: string,
) {
  const params = new URLSearchParams({ module: "organization", organization: tenantId, section });
  return `/dashboard?${params}`;
}

function OrganizationSectionLink({
  tenantId,
  section,
  current,
  label,
}: {
  tenantId: string;
  section: OrganizationSection;
  current: string;
  label: string;
}) {
  const active = section === current;
  return (
    <Link
      href={`/dashboard?module=organization&organization=${tenantId}&section=${section}`}
      aria-current={active ? "page" : undefined}
      className={`rounded-t-lg px-3 py-2 text-sm font-medium ${active ? "border-b-2 border-emerald-800 text-emerald-900" : "text-stone-600 hover:bg-stone-100"}`}
    >
      {label}
    </Link>
  );
}

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<p className="p-8 text-stone-600">Loading dashboard...</p>}>
      <Dashboard searchParams={searchParams} />
    </Suspense>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/dashboard">, "searchParams">) {
  const session = await getSession();

  if (!session) {
    redirect("/login");
  }
  if (!await hasOrganization(session.user.id)) {
    redirect("/onboarding");
  }

  const {
    module: moduleId,
    organization: organizationId,
    section: sectionParam,
    optionType: optionTypeParam,
    q: optionQueryParam,
    missing: missingParam,
    page: pageParam,
    trail: trailParam,
  } = await searchParams;
  const legacyTrailSection = moduleId === "conditions-reports" ? "conditions-reports"
    : moduleId === "organization" && sectionParam === "report-options" ? "report-options" : undefined;
  const selectedModule = modules.find((module) => module.id === (legacyTrailSection ? "trails" : moduleId ?? "trails"));
  const locale = await getCurrentDisplayLanguage();
  const text = translations[locale];

  if (!selectedModule) {
    notFound();
  }

  if (organizationId !== undefined && typeof organizationId !== "string") {
    notFound();
  }
  if (selectedModule.id === "trails" && !legacyTrailSection && sectionParam !== undefined &&
      (typeof sectionParam !== "string" || !["trails", "conditions-reports", "report-options"].includes(sectionParam))) {
    notFound();
  }
  const trailSection: TrailSection = legacyTrailSection ??
    (sectionParam === "conditions-reports" || sectionParam === "report-options" ? sectionParam : "trails");
  if (selectedModule.id === "trails" && trailSection === "conditions-reports" &&
      trailParam !== undefined &&
      (typeof trailParam !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trailParam))) {
    notFound();
  }
  if (selectedModule.id === "organization" &&
      (sectionParam !== undefined &&
        (typeof sectionParam !== "string" ||
          !["members", "languages", "roles"].includes(sectionParam)))) {
    notFound();
  }
  const organizationSection: OrganizationSection =
    sectionParam === "languages" || sectionParam === "roles" ? sectionParam : "members";
  if (selectedModule.id === "trails" && trailSection === "report-options" &&
      (optionTypeParam !== undefined &&
        (typeof optionTypeParam !== "string" || (optionTypeParam !== "status" && optionTypeParam !== "condition")))) {
    notFound();
  }
  const optionType: TrailOptionSelection["type"] = optionTypeParam === "status" ? "status" : "condition";
  if (selectedModule.id === "trails" && trailSection === "report-options" &&
      ((optionQueryParam !== undefined && typeof optionQueryParam !== "string") ||
        typeof optionQueryParam === "string" && optionQueryParam.length > 100 ||
        (missingParam !== undefined && missingParam !== "1") ||
        (pageParam !== undefined && (typeof pageParam !== "string" || !/^\d+$/.test(pageParam))))) {
    notFound();
  }
  const pageNumber = typeof pageParam === "string" && /^\d+$/.test(pageParam) ? Number(pageParam) : 1;
  if (selectedModule.id === "trails" && trailSection === "report-options" &&
      (!Number.isSafeInteger(pageNumber) || pageNumber < 1)) {
    notFound();
  }
  const trailOptionSelection: TrailOptionSelection | undefined =
    selectedModule.id === "trails" && trailSection === "report-options"
      ? {
          type: optionType,
          query: typeof optionQueryParam === "string" ? optionQueryParam : "",
          missingTranslations: missingParam === "1",
          page: pageNumber,
        }
      : undefined;
  const organizationView = await getOrganizationView(session.user.id, typeof organizationId === "string" ? organizationId : undefined, trailOptionSelection);
  if (organizationView?.invalidSelection) notFound();
  const permissions = organizationView?.selected?.permissions;
  const requiredReadPermissions: Record<string, (keyof NonNullable<typeof permissions>)[]> = {
    trails: ["trails_read"],
    displays: ["displays_read"],
  };
  const canReadTrailSection = (section: TrailSection) => {
    if (section === "trails") return !!permissions?.trails_read;
    if (section === "conditions-reports") return !!(permissions?.trails_read && permissions.trail_condition_updates_read && permissions.trail_statuses_read && permissions.trail_condition_tags_read);
    return !!(permissions?.trail_statuses_read || permissions?.trail_condition_tags_read);
  };
  const canReadModule = (moduleId: string) =>
    moduleId === "timeline" || moduleId === "organization" || moduleId === "access-points" || moduleId === "roads" ||
    (moduleId === "trails" && (["trails", "conditions-reports", "report-options"] as const).some(canReadTrailSection)) ||
    (requiredReadPermissions[moduleId]?.every((permission) => permissions?.[permission]) ?? false);
  if (moduleId === undefined && !canReadModule(selectedModule.id)) {
    const fallback = modules.find((module) => module.id !== selectedModule.id && canReadModule(module.id));
    if (fallback) redirect(`/dashboard?module=${fallback.id}`);
  }
  if (!canReadModule(selectedModule.id)) notFound();
  if (selectedModule.id === "trails" && !canReadTrailSection(trailSection)) {
    if (sectionParam === undefined && !legacyTrailSection) {
      const fallback = (["trails", "conditions-reports", "report-options"] as const).find(canReadTrailSection);
      if (fallback) redirect(`/dashboard?module=trails&organization=${organizationView?.selected?.id}&section=${fallback}`);
    }
    notFound();
  }
  if (selectedModule.id === "trails" && trailSection === "report-options" &&
      optionTypeParam === undefined && !permissions?.trail_condition_tags_read && permissions?.trail_statuses_read) {
    redirect(`/dashboard?module=trails&organization=${organizationView?.selected?.id}&section=report-options&optionType=status`);
  }
  if (selectedModule.id === "trails" && trailSection === "report-options" &&
      !permissions?.[optionType === "status" ? "trail_statuses_read" : "trail_condition_tags_read"]) {
    notFound();
  }
  if (selectedModule.id === "organization" &&
      ((organizationSection === "languages" && !organizationView?.selected?.isOwner) ||
       (organizationSection === "roles" && !organizationView?.selected?.permissions.roles_manage))) {
    notFound();
  }
  const trailResult = ((selectedModule.id === "trails" && trailSection === "trails") || selectedModule.id === "displays") &&
      organizationView?.selected?.permissions.trails_read
    ? await getTrails(session.user.id, organizationView.selected.id) : null;
  if (selectedModule.id === "trails" && trailResult?.status === "forbidden") notFound();
  const trails = trailResult?.status === "success" ? trailResult.trails : [];
  const displayResult = selectedModule.id === "displays" && organizationView?.selected
    ? await getDisplays(session.user.id, organizationView.selected.id) : null;
  if (selectedModule.id === "displays" && displayResult?.status === "forbidden") notFound();
  const displays = displayResult?.status === "success" ? displayResult.displays : [];
  const trailConditionReportData = selectedModule.id === "trails" && trailSection === "conditions-reports" && organizationView?.selected
    ? await getTrailConditionUpdateData(
        session.user.id,
        organizationView.selected.id,
        typeof trailParam === "string" ? trailParam : undefined,
      )
    : null;
  if (trailConditionReportData?.invalidSelection) notFound();
  if (trailConditionReportData?.accessDenied) notFound();
  const visibleModules = modules.filter((module) => canReadModule(module.id));

  return (
    <div className="flex flex-1 flex-col bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-8">
          <span className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800">
            {text.brand}
          </span>
          <UserPreferencesMenu userName={session.user.name} />
        </div>
      </header>
      <div className="flex flex-1 flex-col sm:flex-row">
        <nav
          aria-label={text.workspaceModules}
          className="border-b border-stone-200 bg-white sm:w-28 sm:shrink-0 sm:border-r sm:border-b-0"
        >
          <NavRailList>
            {visibleModules.map((module) => {
              const selected = module.id === selectedModule.id;
              return (
                <li key={module.id} className="min-w-0">
                  <Link
                    href={`/dashboard?${new URLSearchParams({
                      module: module.id,
                      ...(organizationView.selected ? { organization: organizationView.selected.id } : {}),
                    })}`}
                    aria-current={selected ? "page" : undefined}
                    className="nav-rail-link group flex min-h-18 flex-col items-center gap-1 rounded-xl px-1 py-1 text-center text-[11px] leading-tight font-medium text-stone-600 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:min-h-20 sm:text-xs"
                  >
                    <span
                      className={`nav-rail-pill flex h-8 w-14 items-center justify-center rounded-full transition ${
                        selected
                          ? "bg-emerald-100 text-emerald-900"
                          : "text-stone-600 group-hover:bg-stone-200"
                      }`}
                    >
                      <ModuleIcon className="nav-rail-icon h-6 w-6">{module.icon}</ModuleIcon>
                    </span>
                    <span className={`nav-rail-label ${selected ? "font-semibold text-emerald-900" : ""}`}>
                      {text[module.name]}
                    </span>
                  </Link>
                </li>
              );
            })}
          </NavRailList>
        </nav>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12 sm:px-10 sm:py-16">
          {organizationView && selectedModule.id === "trails" ? (
            <section aria-labelledby="module-heading">
              <h1 id="module-heading" className="text-2xl font-semibold tracking-tight">{text.trails}</h1>
              {organizationView.organizations.length > 1 && <nav aria-label={text.selectOrganization} className="mt-4 flex flex-wrap gap-2">
                {organizationView.organizations.map((organization) => {
                  const params = new URLSearchParams({ module: "trails", organization: organization.id, section: trailSection });
                  if (trailOptionSelection) {
                    params.set("optionType", trailOptionSelection.type);
                    if (trailOptionSelection.query) params.set("q", trailOptionSelection.query);
                    if (trailOptionSelection.missingTranslations) params.set("missing", "1");
                    if (trailOptionSelection.page > 1) params.set("page", String(trailOptionSelection.page));
                  }
                  return <Link key={organization.id}
                    href={`/dashboard?${params}`}
                    aria-current={organization.id === organizationView.selected?.id ? "page" : undefined}
                    className={`rounded-lg border px-3 py-2 text-sm ${organization.id === organizationView.selected?.id ? "border-emerald-700 bg-emerald-50 font-semibold" : "border-stone-300 bg-white"}`}>{organization.name}</Link>;
                })}
              </nav>}
              {organizationView.selected ? <>
                <h3 className="mt-5 text-xl font-semibold">{organizationView.selected.name}</h3>
                <nav aria-label={text.trailSections} className="mt-5 flex flex-wrap gap-2 border-b border-stone-200 pb-3">
                  {([
                    ["trails", text.trails],
                    ["conditions-reports", text.trailConditionReports],
                    ["report-options", text.reportOptions],
                  ] as const).filter(([section]) => canReadTrailSection(section)).map(([section, label]) => (
                    <Link key={section}
                      href={`/dashboard?module=trails&organization=${organizationView.selected?.id}&section=${section}`}
                      aria-current={trailSection === section ? "page" : undefined}
                      className={`rounded-t-lg px-3 py-2 text-sm font-medium ${trailSection === section ? "border-b-2 border-emerald-800 text-emerald-900" : "text-stone-600 hover:bg-stone-100"}`}>
                      {label}
                    </Link>
                  ))}
                </nav>
                {trailSection === "trails" && <TrailModule key={organizationView.selected.id} tenantId={organizationView.selected.id} languages={organizationView.selected.languages}
                  trails={trails} canCreate={organizationView.selected.permissions.trails_create}
                  canUpdate={organizationView.selected.permissions.trails_update} canDelete={organizationView.selected.permissions.trails_delete} />}
                {trailSection === "conditions-reports" && trailConditionReportData && <TrailConditionUpdates
                  key={organizationView.selected.id}
                  tenantId={organizationView.selected.id}
                  data={trailConditionReportData}
                />}
                {trailSection === "report-options" && <ReportOptions
                  tenantId={organizationView.selected.id}
                  languages={organizationView.selected.languages}
                  options={organizationView.selected.trailOptions}
                  pageSize={organizationView.selected.trailOptionPageSize}
                  canReadStatus={organizationView.selected.permissions.trail_statuses_read}
                  canReadCondition={organizationView.selected.permissions.trail_condition_tags_read}
                  canCreate={organizationView.selected.permissions[optionType === "status" ? "trail_statuses_create" : "trail_condition_tags_create"]}
                  canUpdate={organizationView.selected.permissions[optionType === "status" ? "trail_statuses_update" : "trail_condition_tags_update"]}
                  canDelete={organizationView.selected.permissions[optionType === "status" ? "trail_statuses_delete" : "trail_condition_tags_delete"]}
                  selectedType={optionType}
                  query={typeof optionQueryParam === "string" ? optionQueryParam : ""}
                  missingTranslations={missingParam === "1"}
                  page={Math.min(pageNumber, organizationView.selected.trailOptionPageCount)}
                  pageCount={organizationView.selected.trailOptionPageCount}
                  total={organizationView.selected.trailOptionTotal}
                  counts={organizationView.selected.trailOptionCounts}
                />}
              </> : <p className="mt-4 text-stone-600">{text.noOrganizations}</p>}
            </section>
          ) : organizationView && selectedModule.id === "organization" ? (
            <section aria-labelledby="module-heading">
              <h1 id="module-heading" className="text-2xl font-semibold tracking-tight">
                {organizationSection === "members" ? text.members
                  : organizationSection === "roles" ? text.roles : text.requiredLanguages}
              </h1>
              {organizationView.organizations.length > 1 && (
                <nav aria-label={text.selectOrganization} className="mt-4 flex flex-wrap gap-2">
                  {organizationView.organizations.map((organization) => (
                    <Link key={organization.id}
                      href={organizationHref(organization.id, organizationSection)}
                      aria-current={organization.id === organizationView.selected?.id ? "page" : undefined}
                      className={`rounded-lg border px-3 py-2 text-sm ${organization.id === organizationView.selected?.id ? "border-emerald-700 bg-emerald-50 font-semibold" : "border-stone-300 bg-white"}`}>
                      {organization.name}
                    </Link>
                  ))}
                </nav>
              )}
              {organizationView.selected ? (
                <>
                  <h3 className="mt-5 text-xl font-semibold">{organizationView.selected.name}</h3>
                  <nav aria-label={text.organizationSections} className="mt-5 flex flex-wrap gap-2 border-b border-stone-200 pb-3">
                    <OrganizationSectionLink tenantId={organizationView.selected.id} section="members" current={organizationSection} label={text.members} />
                    {organizationView.selected.permissions.roles_manage &&
                      <OrganizationSectionLink tenantId={organizationView.selected.id} section="roles" current={organizationSection} label={text.roles} />
                    }
                    {organizationView.selected.isOwner &&
                      <OrganizationSectionLink tenantId={organizationView.selected.id} section="languages" current={organizationSection} label={text.requiredLanguages} />
                    }
                  </nav>
                  {organizationSection === "members" && <div className="mt-4 max-w-3xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
                    <h4 className="text-lg font-semibold">{text.members}</h4>
                    <ul className="mt-3 divide-y divide-stone-200">
                      {organizationView.selected.members.map((member) => {
                        const selected = organizationView.selected;
                        if (!selected) return null;
                        return <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <div>
                            <p className="font-medium">{member.name}</p>
                            <p className="text-sm text-stone-600">{member.email} · {member.isOwner ? text.owner : (locale === "fr" ? member.roleFr || member.roleEn : member.roleEn || member.roleFr) || text.noRole}</p>
                          </div>
                          <div className="flex flex-wrap items-end gap-3">
                            {selected.permissions.roles_assign &&
                              (!member.isOwner || (selected.isOwner && selected.ownerCount > 1)) && (
                              <EditMemberRoleForm key={member.roleId ?? "unassigned"} tenantId={selected.id} userId={member.id} name={member.name} roleId={member.roleId} roles={selected.roles} permissions={selected.permissions}
                                ownerRoleId={selected.isOwner && (member.id !== session.user.id || member.isOwner) ? selected.ownerRoleId : undefined} />
                            )}
                            {selected.permissions.members_manage &&
                              (!member.isOwner || (selected.isOwner && selected.ownerCount > 1)) && (
                              <RemoveMemberForm tenantId={selected.id} userId={member.id} name={member.name} />
                            )}
                          </div>
                        </li>;
                      })}
                    </ul>
                    {organizationView.selected.permissions.members_manage && (
                      <>
                        <InviteMemberForm key={organizationView.selected.id} tenantId={organizationView.selected.id} roles={organizationView.selected.roles} canAssignRoles={organizationView.selected.permissions.roles_assign} permissions={organizationView.selected.permissions} />
                        <PendingInvitations tenantId={organizationView.selected.id} invitations={organizationView.selected.invitations} />
                      </>
                    )}
                    <PendingInvitationAcceptance />
                  </div>}
                  {organizationSection === "roles" && <CustomRoles key={organizationView.selected.id}
                    tenantId={organizationView.selected.id} languages={organizationView.selected.languages} roles={organizationView.selected.roles}
                    ownRoleId={organizationView.selected.members.find((member) => member.id === session.user.id)?.roleId ?? null} />}
                  {organizationSection === "languages" && <div className="mt-4 max-w-3xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
                    <h4 className="text-lg font-semibold">{text.requiredLanguages}</h4>
                    <p className="mt-1 text-sm text-stone-600">{text.requiredLanguagesDescription}</p>
                    <LanguagesForm key={organizationView.selected.id} tenantId={organizationView.selected.id} languages={organizationView.selected.languages} />
                  </div>}
                </>
              ) : <p className="mt-4 text-stone-600">{text.noOrganizations}</p>}
            </section>
          ) : organizationView && selectedModule.id === "displays" ? (
            <section aria-labelledby="module-heading">
              <h1 id="module-heading" className="text-2xl font-semibold tracking-tight">{text.displays}</h1>
              {organizationView.organizations.length > 1 && (
                <nav aria-label={text.selectOrganization} className="mt-4 flex flex-wrap gap-2">
                  {organizationView.organizations.map((organization) => (
                    <Link key={organization.id}
                      href={`/dashboard?module=displays&organization=${organization.id}`}
                      aria-current={organization.id === organizationView.selected?.id ? "page" : undefined}
                      className={`rounded-lg border px-3 py-2 text-sm ${organization.id === organizationView.selected?.id ? "border-emerald-700 bg-emerald-50 font-semibold" : "border-stone-300 bg-white"}`}>
                      {organization.name}
                    </Link>
                  ))}
                </nav>
              )}
              {organizationView.selected ? <>
                <h3 className="mt-5 text-xl font-semibold">{organizationView.selected.name}</h3>
                <DisplayModule key={organizationView.selected.id} tenantId={organizationView.selected.id} languages={organizationView.selected.languages}
                  displays={displays} trails={trails}
                  canCreate={organizationView.selected.permissions.displays_create && organizationView.selected.permissions.trails_read}
                  canUpdate={organizationView.selected.permissions.displays_update && organizationView.selected.permissions.trails_read}
                  canDelete={organizationView.selected.permissions.displays_delete} />
              </> : <p className="mt-4 text-stone-600">{text.noOrganizations}</p>}
            </section>
          ) : <section
            aria-labelledby="module-heading"
            className="max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800">
              <ModuleIcon className="h-6 w-6">{selectedModule.icon}</ModuleIcon>
            </div>
            <p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
              {text.comingSoon}
            </p>
            <h1 id="module-heading" className="mt-2 text-2xl font-semibold tracking-tight">
              {text[selectedModule.name]}
            </h1>
            <p className="mt-3 leading-7 text-stone-600">
              {text[selectedModule.description]}
            </p>
          </section>}
        </main>
      </div>
    </div>
  );
}
