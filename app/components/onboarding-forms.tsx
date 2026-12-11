"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { completeOnboarding, createOnboardingOrganization, declineOnboardingInvitation } from "../actions/organizations";
import { locales, translations, type Locale } from "@/src/lib/translations";
import type { OrganizationActionState } from "@/src/services/organizations";
import { useLocale } from "./locale-provider";
import { InvitationDetails, useInvitationDetails } from "./invitation-details";

const initialState: OrganizationActionState = { status: "idle" };
const inputClass = "mt-2 block w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "mt-4 rounded-lg bg-emerald-800 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

function Feedback({ state }: { state: OrganizationActionState }) {
  const text = translations[useLocale()];
  if (state.status === "idle") return null;
  const message = state.status === "success" ? text.onboardingDone
    : state.status === "invalidInvitation" ? text.invitationInvalid
    : state.status === "invalid" ? text.organizationInvalid
    : state.status === "forbidden" ? text.organizationForbidden : text.organizationError;
  return (
    <div role={state.status === "success" ? "status" : "alert"} className={`mt-3 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>
      {message}
      {state.status === "success" && <Link href="/dashboard?module=organization" className="ml-2 font-semibold underline">{text.openDashboard}</Link>}
    </div>
  );
}

export function CreateOrganizationForm() {
  const text = translations[useLocale()];
  const router = useRouter();
  const [state, action, pending] = useActionState(createOnboardingOrganization, { status: "idle" });
  const [name, setName] = useState("");
  const [languages, setLanguages] = useState<Locale[]>([...locales]);
  useEffect(() => {
    if (state.status === "success") {
      sessionStorage.removeItem("trails-invitation");
      window.dispatchEvent(new Event("trails-invitation-change"));
      router.replace(`/dashboard?module=organization&organization=${encodeURIComponent(state.organizationId)}`);
    }
  }, [router, state]);
  if (state.status === "success") {
    return <noscript><a href={`/dashboard?module=organization&organization=${encodeURIComponent(state.organizationId)}`}>{text.openDashboard}</a></noscript>;
  }
  return (
    <form action={action} onReset={(event) => event.preventDefault()} className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold">{text.createOrganization}</h2>
      <p className="mt-2 text-sm text-stone-600">{text.createOrganizationHint}</p>
      <input type="hidden" name="kind" value="create" />
      <label className="mt-4 block text-sm font-semibold">{text.organizationName}
        <input className={inputClass} name="name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <fieldset className="mt-4" aria-describedby={state.status === "invalidLanguages" ? "onboarding-languages-hint onboarding-languages-error" : "onboarding-languages-hint"}>
        <legend className="text-sm font-semibold">{text.onboardingLanguages}</legend>
        <p id="onboarding-languages-hint" className="mt-1 text-sm text-stone-600">{text.onboardingLanguagesHint}</p>
        <div className="mt-3 flex flex-wrap gap-5">
          {locales.map((language) => (
            <label key={language} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="languages" value={language} checked={languages.includes(language)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setLanguages((current) => checked
                    ? [...current, language]
                    : current.filter((item) => item !== language));
                }} />
              {language === "en" ? text.english : text.french}
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" className={buttonClass} disabled={pending}>{pending ? text.saving : text.createOrganization}</button>
      {state.status === "invalidLanguages"
        ? <p id="onboarding-languages-error" role="alert" className="mt-3 text-sm text-red-800">{text.onboardingLanguagesInvalid}</p>
        : <Feedback state={state} />}
    </form>
  );
}

export function AcceptInvitationForm() {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(completeOnboarding, initialState);
  const [declineState, declineAction, declining] = useActionState(declineOnboardingInvitation, initialState);
  const [editedValue, setEditedValue] = useState<string | null>(null);
  const savedValue = useSyncExternalStore(
    (callback) => {
      window.addEventListener("trails-invitation-change", callback);
      return () => window.removeEventListener("trails-invitation-change", callback);
    },
    () => sessionStorage.getItem("trails-invitation") ?? "",
    () => "",
  );
  const value = editedValue ?? savedValue;
  const details = useInvitationDetails(/(?:#invite=)?[A-Za-z0-9_-]{43}$/.test(value) ? value : "");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const saved = sessionStorage.getItem("trails-invitation");
    if (saved && inputRef.current) inputRef.current.value = saved;
  }, []);
  useEffect(() => {
    if (state.status === "success" || declineState.status === "success") {
      sessionStorage.removeItem("trails-invitation");
      window.dispatchEvent(new Event("trails-invitation-change"));
    }
  }, [state.status, declineState.status]);
  return (
    <form action={action} className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold">{text.joinOrganization}</h2>
      <input type="hidden" name="kind" value="accept" />
      <label className="mt-4 block text-sm font-semibold">{text.invitationLink}
        <input ref={inputRef} className={inputClass} name="invitation" required autoComplete="off" onChange={(event) => setEditedValue(event.target.value)} />
      </label>
      {value && /(?:#invite=)?[A-Za-z0-9_-]{43}$/.test(value) && <InvitationDetails details={details} />}
      <button type="submit" className={buttonClass} disabled={pending || declining || state.status === "success" || declineState.status === "success" || Boolean(details && details.status !== "pending")}>{pending ? text.saving : text.acceptInvitation}</button>
      <button type="submit" formAction={declineAction} className="ml-3 mt-4 rounded-lg border border-stone-300 px-5 py-3 text-sm font-semibold disabled:opacity-60" disabled={pending || declining || state.status === "success" || declineState.status === "success" || Boolean(details && details.status !== "pending")}>{declining ? text.saving : text.declineInvitation}</button>
      <Feedback state={state} />
      {declineState.status === "success" ? <p role="status" className="mt-3 text-sm text-emerald-800">{text.invitationDeclined}</p> : <Feedback state={declineState} />}
    </form>
  );
}

export function PendingInvitationAcceptance() {
  const hasInvitation = useSyncExternalStore(
    (callback) => {
      window.addEventListener("storage", callback);
      window.addEventListener("trails-invitation-change", callback);
      return () => {
        window.removeEventListener("storage", callback);
        window.removeEventListener("trails-invitation-change", callback);
      };
    },
    () => {
      const token = sessionStorage.getItem("trails-invitation");
      return Boolean(token && /^[A-Za-z0-9_-]{43}$/.test(token));
    },
    () => false,
  );
  return hasInvitation ? <div className="mt-6"><AcceptInvitationForm /></div> : null;
}
