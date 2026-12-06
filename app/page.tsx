import { AccountStatus } from "./components/account-status";

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center bg-stone-50 px-6 py-16 text-stone-900">
      <div className="w-full max-w-xl">
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-800">
          Trails
        </p>
        <h1 className="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
          Better days on the trails.
        </h1>
        <p className="mt-5 max-w-lg text-lg leading-8 text-stone-600">
          Sign in to your account or create one to get started.
        </p>
        <AccountStatus />
      </div>
    </main>
  );
}
