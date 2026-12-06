"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/src/lib/auth-client";

export function SignOutButton({ returnHome = false }: { returnHome?: boolean }) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setSigningOut(true);
    setError("");

    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError("Could not sign out. Please try again.");
        return;
      }

      if (returnHome) {
        router.replace("/");
        router.refresh();
      }
    } catch {
      setError("Could not connect. Please check your connection and try again.");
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
        className="rounded-lg border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-800 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60"
      >
        {signingOut ? "Signing out..." : "Sign out"}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
