import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getSession } from "@/src/lib/auth-guard";
import { getCurrentDisplayLanguage } from "@/src/lib/user-preferences";
import { translations } from "@/src/lib/translations";
import { getOrganizationView, hasOrganization } from "@/src/lib/organizations";
import { UserPreferencesMenu } from "../components/user-preferences-menu";
import { InviteMemberForm, LanguagesForm, RemoveMemberForm } from "../components/organization-forms";
import { AcceptInvitationForm } from "../components/onboarding-forms";
import { getTrails } from "@/src/lib/trails";
import { TrailModule } from "../components/trail-forms";
import { ReportOptions } from "../components/report-options";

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
    id: "conditions-reports",
    name: "conditionsReports",
    description: "conditionsReportsDescription",
    icon: (
      <>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v5h4M9 12h6M9 16h6" />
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

  const { module: moduleId, organization: organizationId } = await searchParams;
  const selectedModule = modules.find((module) => module.id === (moduleId ?? "trails"));
  const text = translations[await getCurrentDisplayLanguage()];

  if (!selectedModule) {
    notFound();
  }

  if ((selectedModule.id === "organization" || selectedModule.id === "trails" || selectedModule.id === "conditions-reports") && organizationId !== undefined && typeof organizationId !== "string") {
    notFound();
  }
  const organizationView = selectedModule.id === "organization" || selectedModule.id === "trails" || selectedModule.id === "conditions-reports"
    ? await getOrganizationView(session.user.id, typeof organizationId === "string" ? organizationId : undefined)
    : null;
  if (organizationView?.invalidSelection) notFound();
  const trails = selectedModule.id === "trails" && organizationView?.selected
    ? await getTrails(session.user.id, organizationView.selected.id) : [];
  const reportOptionsOrganization = selectedModule.id === "conditions-reports"
    ? organizationView?.selected ?? null
    : null;

  return (
    <div className="flex flex-1 flex-col bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-8">
          <span className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800">
            {text.brand}
          </span>
          <UserPreferencesMenu />
        </div>
      </header>
      <div className="flex flex-1 flex-col sm:flex-row">
        <nav
          aria-label={text.workspaceModules}
          className="border-b border-stone-200 bg-white sm:w-28 sm:shrink-0 sm:border-r sm:border-b-0"
        >
          <ul className="grid grid-cols-5 gap-1 px-1 py-3 sm:sticky sm:top-0 sm:flex sm:flex-col sm:gap-2 sm:px-2 sm:py-6">
            {modules.map((module) => {
              const selected = module.id === selectedModule.id;
              return (
                <li key={module.id} className="min-w-0">
                  <Link
                    href={`/dashboard?module=${module.id}`}
                    aria-current={selected ? "page" : undefined}
                    className="group flex min-h-18 flex-col items-center gap-1 rounded-xl px-1 py-1 text-center text-[11px] leading-tight font-medium text-stone-600 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:min-h-20 sm:text-xs"
                  >
                    <span
                      className={`flex h-8 w-14 items-center justify-center rounded-full transition ${
                        selected
                          ? "bg-emerald-100 text-emerald-900"
                          : "text-stone-600 group-hover:bg-stone-200"
                      }`}
                    >
                      <ModuleIcon className="h-6 w-6">{module.icon}</ModuleIcon>
                    </span>
                    <span className={selected ? "font-semibold text-emerald-900" : undefined}>
                      {text[module.name]}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12 sm:px-10 sm:py-16">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-emerald-800">
            {text.workspace}
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            {text.welcome}, {session.user.name}
          </h1>
          <p className="mt-3 max-w-2xl leading-7 text-stone-600">
            {text.dashboardDescription}
          </p>

          {organizationView && selectedModule.id === "trails" ? (
            <section aria-labelledby="module-heading" className="mt-10">
              <h2 id="module-heading" className="text-2xl font-semibold tracking-tight">{text.trails}</h2>
              {organizationView.organizations.length > 1 && <nav aria-label={text.selectOrganization} className="mt-4 flex flex-wrap gap-2">
                {organizationView.organizations.map((organization) => <Link key={organization.id}
                  href={`/dashboard?module=trails&organization=${organization.id}`}
                  aria-current={organization.id === organizationView.selected?.id ? "page" : undefined}
                  className={`rounded-lg border px-3 py-2 text-sm ${organization.id === organizationView.selected?.id ? "border-emerald-700 bg-emerald-50 font-semibold" : "border-stone-300 bg-white"}`}>{organization.name}</Link>)}
              </nav>}
              {organizationView.selected ? <>
                <h3 className="mt-5 text-xl font-semibold">{organizationView.selected.name}</h3>
                <TrailModule key={organizationView.selected.id} tenantId={organizationView.selected.id} languages={organizationView.selected.languages}
                  trails={trails} canManage={organizationView.selected.role === "owner" || organizationView.selected.role === "admin"} />
              </> : <p className="mt-4 text-stone-600">{text.noOrganizations}</p>}
            </section>
          ) : organizationView && selectedModule.id === "organization" ? (
            <section aria-labelledby="module-heading" className="mt-10 max-w-3xl">
              <h2 id="module-heading" className="text-2xl font-semibold tracking-tight">{text.organization}</h2>
              {organizationView.organizations.length > 1 && (
                <nav aria-label={text.selectOrganization} className="mt-4 flex flex-wrap gap-2">
                  {organizationView.organizations.map((organization) => (
                    <Link key={organization.id} href={`/dashboard?module=organization&organization=${organization.id}`}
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
                  <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
                    <h4 className="text-lg font-semibold">{text.members}</h4>
                    <ul className="mt-3 divide-y divide-stone-200">
                      {organizationView.selected.members.map((member) => (
                        <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <div>
                            <p className="font-medium">{member.name}</p>
                            <p className="text-sm text-stone-600">{member.email} · {member.role ? text[member.role] : text.noRole}</p>
                          </div>
                          {(organizationView.selected?.role === "owner" && member.role !== "owner" ||
                            organizationView.selected?.role === "admin" && member.role === "staff") && (
                            <RemoveMemberForm tenantId={organizationView.selected.id} userId={member.id} name={member.name} />
                          )}
                        </li>
                      ))}
                    </ul>
                    {(organizationView.selected.role === "owner" || organizationView.selected.role === "admin") && (
                      <InviteMemberForm key={organizationView.selected.id} tenantId={organizationView.selected.id} canAddAdmin={organizationView.selected.role === "owner"} />
                    )}
                  </div>
                  <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
                    <h4 className="text-lg font-semibold">{text.requiredLanguages}</h4>
                    <p className="mt-1 text-sm text-stone-600">{text.requiredLanguagesDescription}</p>
                    {organizationView.selected.role === "owner" ? (
                      <LanguagesForm key={organizationView.selected.id} tenantId={organizationView.selected.id} languages={organizationView.selected.languages} />
                    ) : (
                      <ul className="mt-4 flex flex-wrap gap-4 text-sm">
                        {organizationView.selected.languages.map((language) => <li key={language}>{language === "en" ? text.english : text.french}</li>)}
                      </ul>
                    )}
                  </div>
                  <ReportOptions
                    tenantId={organizationView.selected.id}
                    languages={organizationView.selected.languages}
                    options={organizationView.selected.reportOptions}
                    canManage={organizationView.selected.role === "owner" || organizationView.selected.role === "admin"}
                  />
                  <div className="mt-4"><AcceptInvitationForm /></div>
                </>
              ) : <p className="mt-4 text-stone-600">{text.noOrganizations}</p>}
            </section>
          ) : <section
            aria-labelledby="module-heading"
            className="mt-10 max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800">
              <ModuleIcon className="h-6 w-6">{selectedModule.icon}</ModuleIcon>
            </div>
            <p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
              {text.comingSoon}
            </p>
            <h2 id="module-heading" className="mt-2 text-2xl font-semibold tracking-tight">
              {text[selectedModule.name]}
            </h2>
            <p className="mt-3 leading-7 text-stone-600">
              {text[selectedModule.description]}
            </p>
            {reportOptionsOrganization && (
              <Link
                href={`/dashboard?module=organization&organization=${reportOptionsOrganization.id}`}
                className="mt-5 inline-flex rounded-lg border border-emerald-800 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                {text.reportsOptionsLink}
              </Link>
            )}
          </section>}
        </main>
      </div>
    </div>
  );
}
