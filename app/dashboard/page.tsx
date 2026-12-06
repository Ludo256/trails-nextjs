import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getSession } from "@/src/lib/auth-guard";
import { SignOutButton } from "../components/sign-out-button";

export const metadata: Metadata = { title: "Dashboard | Trails" };

const modules: { name: string; icon: ReactNode }[] = [
  {
    name: "Trails",
    icon: (
      <>
        <path d="m3 19 6-10 4 6 2-3 6 7H3Z" />
        <path d="m8 19 2-3" />
        <circle cx="17" cy="6" r="2" />
      </>
    ),
  },
  {
    name: "Reports",
    icon: (
      <>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v5h4M9 12h6M9 16h6" />
      </>
    ),
  },
  {
    name: "Schedule",
    icon: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2" />
      </>
    ),
  },
  {
    name: "Dictionary",
    icon: (
      <>
        <path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2V5Z" />
        <path d="M4 18a2 2 0 0 1 2-2h13M8 7h7M8 10h5" />
      </>
    ),
  },
  {
    name: "User management",
    icon: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-1a6 6 0 0 1 12 0v1H3ZM16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1h-3" />
      </>
    ),
  },
];

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="p-8 text-stone-600">Loading dashboard...</p>}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const session = await getSession();

  if (!session) {
    redirect("/login");
  }

  return (
    <div className="flex flex-1 flex-col bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-8">
          <span className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800">
            Trails
          </span>
          <SignOutButton returnHome />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12 sm:px-8 sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-emerald-800">
          Your workspace
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Welcome, {session.user.name}
        </h1>
        <p className="mt-3 max-w-2xl leading-7 text-stone-600">
          Your trail management workspace is taking shape. Explore the modules
          coming to Trails.
        </p>

        <section className="mt-12" aria-labelledby="modules-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="modules-heading" className="text-xl font-semibold">
              Modules
            </h2>
            <p className="text-sm text-stone-500">Available in a future update</p>
          </div>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((module) => (
              <li
                key={module.name}
                className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-6 w-6"
                  >
                    {module.icon}
                  </svg>
                </div>
                <h3 className="mt-5 font-semibold">{module.name}</h3>
                <p className="mt-1 text-sm text-stone-500">Coming soon</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
