"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/src/lib/auth-client";
import { translations } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";

export function SignOutButton({ returnHome = false }: { returnHome?: boolean }) {
  const router = useRouter();
  const text = translations[useLocale()];
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setSigningOut(true);
    setError("");

    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError(text.signOutError);
        return;
      }

      if (returnHome) {
        router.replace("/");
        router.refresh();
      }
    } catch {
      setError(text.connectionError);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-stone-800 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60"
      >
        {signingOut ? text.signingOut : text.signOut}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
