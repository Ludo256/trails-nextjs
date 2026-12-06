"use client";

import { AccountStatus } from "./components/account-status";
import { useLocale } from "./components/locale-provider";
import { translations } from "@/src/lib/translations";

export default function Home() {
  const text = translations[useLocale()];

  return (
    <main className="relative flex flex-1 items-center justify-center bg-stone-50 px-6 py-16 text-stone-900">
      <div className="w-full max-w-xl">
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800">
          {text.brand}
        </p>
        <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
          {text.homeTitle}
        </h1>
        <p className="mt-5 max-w-lg text-lg leading-8 text-stone-600">
          {text.homeDescription}
        </p>
        <AccountStatus />
      </div>
    </main>
  );
}
