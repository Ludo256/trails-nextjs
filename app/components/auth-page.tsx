"use client";

import Link from "next/link";
import { AuthForm } from "./auth-form";
import { useLocale } from "./locale-provider";
import { translations } from "@/src/lib/translations";

export function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const text = translations[useLocale()];
  const isSignup = mode === "signup";

  return (
    <main className="flex flex-1 items-center justify-center bg-stone-50 px-5 py-12 text-stone-900">
      <div className="w-full max-w-md">
        <Link
          href="/"
          className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700"
        >
          {text.brand}
        </Link>
        <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-3xl font-semibold tracking-tight">
            {isSignup ? text.signupTitle : text.loginTitle}
          </h1>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            {isSignup ? text.signupDescription : text.loginDescription}
          </p>
          <AuthForm mode={mode} />
        </div>
      </div>
    </main>
  );
}
