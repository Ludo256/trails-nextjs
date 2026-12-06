"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/src/lib/auth-client";
import { translations } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";

const inputClassName =
  "mt-2 block w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const text = translations[useLocale()];
  const isSignup = mode === "signup";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (isSignup) {
      const name = String(formData.get("name") ?? "").trim();
      if (!name) {
        setError(text.enterName);
        return;
      }
      if (password !== formData.get("confirmPassword")) {
        setError(text.passwordsMismatch);
        return;
      }
    }

    setPending(true);
    setError("");

    try {
      const result = isSignup
        ? await authClient.signUp.email({
            name: String(formData.get("name") ?? "").trim(),
            email,
            password,
          })
        : await authClient.signIn.email({ email, password });

      if (result.error) {
        setError(
          result.error.status === 429
            ? text.tooManyAttempts
            : isSignup && result.error.status === 422
              ? text.signupError
              : !isSignup && result.error.status === 401
                ? text.loginError
                : text.genericAuthError,
        );
        return;
      }

      router.replace(isSignup || sessionStorage.getItem("trails-invitation") ? "/onboarding" : "/dashboard");
      router.refresh();
    } catch {
      setError(text.connectionError);
    } finally {
      setPending(false);
    }
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="mt-8 space-y-5">
      {isSignup && (
        <div>
          <label htmlFor="name" className="text-sm font-semibold text-stone-800">
            {text.name}
          </label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            required
            className={inputClassName}
          />
        </div>
      )}
      <div>
        <label htmlFor="email" className="text-sm font-semibold text-stone-800">
          {text.email}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className={inputClassName}
        />
      </div>
      <div>
        <label htmlFor="password" className="text-sm font-semibold text-stone-800">
          {text.password}
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          required
          minLength={isSignup ? 8 : undefined}
          maxLength={isSignup ? 128 : undefined}
          aria-describedby={isSignup ? "password-hint" : undefined}
          className={inputClassName}
        />
        {isSignup && (
          <p id="password-hint" className="mt-2 text-sm text-stone-500">
            {text.passwordHint}
          </p>
        )}
      </div>
      {isSignup && (
        <div>
          <label
            htmlFor="confirmPassword"
            className="text-sm font-semibold text-stone-800"
          >
            {text.confirmPassword}
          </label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            className={inputClassName}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-emerald-800 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-wait disabled:opacity-60"
      >
        {pending
          ? isSignup
            ? text.creatingAccount
            : text.signingIn
          : isSignup
            ? text.createAccount
            : text.signIn}
      </button>
      <p className="text-center text-sm text-stone-600">
        {isSignup ? text.alreadyHaveAccount : text.newToTrails}
        <Link
          href={isSignup ? "/login" : "/signup"}
          className="font-semibold text-emerald-800 underline underline-offset-4 hover:text-emerald-950"
        >
          {isSignup ? text.signIn : text.createAccount}
        </Link>
      </p>
    </form>
  );
}
