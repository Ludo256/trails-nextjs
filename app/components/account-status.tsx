"use client";

import Link from "next/link";
import { authClient } from "@/src/lib/auth-client";
import { SignOutButton } from "./sign-out-button";

export function AccountStatus() {
  const { data: session, isPending, error, refetch } = authClient.useSession();

  return (
    <div className="mt-8" aria-live="polite">
      {isPending ? (
        <p className="text-sm text-stone-600">Checking your session...</p>
      ) : error ? (
        <div>
          <p className="text-sm text-red-800">
            Could not check your session. Please try again.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-3 font-semibold text-emerald-800 underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      ) : session ? (
        <div>
          <p className="text-stone-700">
            Signed in as <span className="font-semibold">{session.user.name}</span>.
          </p>
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <Link
              href="/dashboard"
              className="rounded-lg bg-emerald-800 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              Open dashboard
            </Link>
            <SignOutButton />
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Link
            href="/login"
            className="rounded-lg bg-emerald-800 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="rounded-lg border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-800 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            Create an account
          </Link>
        </div>
      )}
    </div>
  );
}
