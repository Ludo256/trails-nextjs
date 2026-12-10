"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { authClient } from "@/src/lib/auth-client";
import { translations } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";
import { InvitationDetails, useInvitationDetails } from "./invitation-details";

export function InvitationLanding() {
  const text = translations[useLocale()];
  const { data: session, isPending, error } = authClient.useSession();
  const token = useSyncExternalStore(subscribeInvitation, getInvitation, () => "");
  const details = useInvitationDetails(token);
  return (
    <main className="flex flex-1 items-center justify-center bg-stone-50 px-5 py-12">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold">{text.invitationReady}</h1>
        {token ? <InvitationDetails details={details} /> : <p className="mt-3 text-sm text-stone-600">{text.invitationInvalid}</p>}
        {details?.status === "pending" && <p className="mt-3 text-sm text-stone-600">{text.invitationReadyDescription}</p>}
        {error ? <p role="alert" className="mt-4 text-sm text-red-800">{text.sessionError}</p> : isPending ? <p className="mt-4 text-sm">{text.checkingSession}</p> : details?.status === "pending" && (
          <div className="mt-6 flex flex-wrap gap-3">
            {session ? <Link className="rounded-lg bg-emerald-800 px-4 py-3 text-sm font-semibold text-white" href="/onboarding">{text.invitationContinue}</Link> : (
              <>
                <Link className="rounded-lg bg-emerald-800 px-4 py-3 text-sm font-semibold text-white" href="/signup">{text.createAccount}</Link>
                <Link className="rounded-lg border border-stone-300 px-4 py-3 text-sm font-semibold" href="/login">{text.signIn}</Link>
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

function subscribeInvitation(callback: () => void) {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("invite");
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
    sessionStorage.setItem("trails-invitation", token);
    window.history.replaceState(null, "", window.location.pathname);
    callback();
  }
  return () => {};
}

function getInvitation() {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("invite") ?? sessionStorage.getItem("trails-invitation");
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : "";
}
