import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getPublicTrailConditionReport } from "@/src/services/trail-reports/trail-condition-reports";
import { LocalTimestamp } from "../../components/local-timestamp";

export default function PublicTrailPage({ params }: PageProps<"/trails/[trailId]">) {
  return (
    <Suspense fallback={<main className="min-h-screen bg-stone-50 p-8 text-stone-600">Loading trail conditions...</main>}>
      <PublicTrail params={params} />
    </Suspense>
  );
}

async function PublicTrail({ params }: { params: Promise<{ trailId: string }> }) {
  const { trailId } = await params;
  const report = await getPublicTrailConditionReport(trailId);
  if (!report) notFound();

  const acceptLanguage = (await headers()).get("accept-language")?.toLowerCase() ?? "";
  const locale = acceptLanguage.split(",").some((language) => language.trim().startsWith("fr"))
    ? "fr"
    : "en";
  const localized = (en: string | null, fr: string | null) =>
    (locale === "fr" ? fr : en) || (locale === "fr" ? en : fr) || "—";
  const labels = locale === "fr"
    ? { title: "État du sentier", status: "État", conditions: "Conditions", updated: "Mis à jour", noReport: "Aucun rapport de conditions n’a encore été publié." }
    : { title: "Trail conditions", status: "Status", conditions: "Conditions", updated: "Updated", noReport: "No trail condition report has been published yet." };

  return (
    <main className="min-h-screen bg-stone-50 px-5 py-12 text-stone-900">
      <article className="mx-auto max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">{labels.title}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{localized(report.trailEn, report.trailFr)}</h1>
        {report.effectiveAt ? (
          <>
            <p className="mt-2 text-sm text-stone-600">
              {labels.updated}: <LocalTimestamp value={report.effectiveAt} />
            </p>
            <section className="mt-6">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-600">{labels.status}</h2>
              <p className="mt-2 text-2xl font-semibold">{localized(report.statusEn, report.statusFr)}</p>
            </section>
            {report.conditions.length > 0 && (
              <section className="mt-6">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-600">{labels.conditions}</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {report.conditions.map((condition, index) => (
                    <li key={`${condition.en ?? condition.fr ?? "condition"}-${index}`} className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm text-emerald-900">
                      {localized(condition.en, condition.fr)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : <p className="mt-6 text-stone-600">{labels.noReport}</p>}
      </article>
    </main>
  );
}
