import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getSession } from "@/src/lib/auth-guard";
import { getCurrentDisplayLanguage } from "@/src/lib/user-preferences";
import { translations } from "@/src/lib/translations";
import { UserPreferencesMenu } from "../components/user-preferences-menu";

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
    id: "users",
    name: "users",
    description: "usersDescription",
    icon: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-1a6 6 0 0 1 12 0v1H3ZM16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1h-3" />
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

  const { module: moduleId } = await searchParams;
  const selectedModule = modules.find((module) => module.id === (moduleId ?? "trails"));
  const text = translations[await getCurrentDisplayLanguage()];

  if (!selectedModule) {
    notFound();
  }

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

          <section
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
          </section>
        </main>
      </div>
    </div>
  );
}
