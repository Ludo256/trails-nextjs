"use client";

import { useState, useTransition } from "react";
import { updateDisplayLanguage } from "../actions/user-preferences";
import { useLocale } from "./locale-provider";
import { translations } from "@/src/lib/translations";
import { SignOutButton } from "./sign-out-button";

export function UserPreferencesMenu({ userName }: { userName?: string }) {
  const locale = useLocale();
  const text = translations[locale];
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function changeLanguage(language: string) {
    setError("");
    startTransition(async () => {
      try {
        await updateDisplayLanguage(language);
      } catch {
        setError(text.languageError);
      }
    });
  }

  return (
    <details className="relative">
      <summary
        aria-label={userName ? `${text.preferences}: ${userName}` : undefined}
        className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 [&::-webkit-details-marker]:hidden"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-5 w-5"
        >
          <circle cx="12" cy="8" r="3" />
          <path d="M5 20a7 7 0 0 1 14 0M19 4v4M17 6h4" />
        </svg>
        <span>{userName ?? text.preferences}</span>
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl border border-stone-200 bg-white p-4 shadow-lg">
        <label
          htmlFor="display-language"
          className="block text-sm font-semibold text-stone-800"
        >
          {text.displayLanguage}
        </label>
        <select
          id="display-language"
          value={locale}
          disabled={pending}
          onChange={(event) => changeLanguage(event.currentTarget.value)}
          className="mt-2 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60"
        >
          <option value="en">{text.english}</option>
          <option value="fr">{text.french}</option>
        </select>
        {pending && <p className="mt-2 text-sm text-stone-600">{text.saving}</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-800">
            {error}
          </p>
        )}
        <div className="mt-4 border-t border-stone-200 pt-4">
          <SignOutButton returnHome />
        </div>
      </div>
    </details>
  );
}
