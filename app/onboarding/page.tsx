import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/src/lib/auth-guard";
import { getCurrentDisplayLanguage } from "@/src/lib/user-preferences";
import { translations } from "@/src/lib/translations";
import { UserPreferencesMenu } from "../components/user-preferences-menu";
import { AcceptInvitationForm, CreateOrganizationForm } from "../components/onboarding-forms";

async function Onboarding() {
  const session = await getSession();
  if (!session) redirect("/login");
  const text = translations[await getCurrentDisplayLanguage()];
  return (
    <main className="flex-1 bg-stone-50 px-5 py-10 text-stone-900">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800">{text.brand}</span>
          <UserPreferencesMenu />
        </div>
        <h1 className="mt-10 text-3xl font-semibold">{text.onboardingTitle}</h1>
        <p className="mt-2 text-stone-600">{text.onboardingDescription}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <CreateOrganizationForm />
          <AcceptInvitationForm />
        </div>
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  return <Suspense fallback={<p className="p-8">Loading...</p>}><Onboarding /></Suspense>;
}
