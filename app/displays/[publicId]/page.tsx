import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getPublicDisplay } from "@/src/services/displays/displays";
import { getSession } from "@/src/lib/auth-guard";
import { isLocale, translations, type Locale } from "@/src/lib/translations";
import { LocalTimestamp } from "../../components/local-timestamp";

export default function PublicDisplayPage({ params, searchParams }: PageProps<"/displays/[publicId]">) {
  return (
    <Suspense fallback={<main className="min-h-screen bg-stone-50 p-8 text-stone-600">Loading trail conditions...</main>}>
      <PublicDisplay params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PublicDisplay({ params, searchParams }: {
  params: Promise<{ publicId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { publicId } = await params;
  const session = await getSession();
  const display = await getPublicDisplay(publicId, session?.user.id);
  if (!display) notFound();

  const { lang } = await searchParams;
  const requested = typeof lang === "string" ? lang.toLowerCase() : "";
  const acceptLanguage = (await headers()).get("accept-language")?.toLowerCase() ?? "";
  const locale: Locale = isLocale(requested)
    ? requested
    : acceptLanguage.split(",").some((language) => language.trim().startsWith("fr")) ? "fr" : "en";
  const text = translations[locale];
  const localized = (en: string | null, fr: string | null) =>
    (locale === "fr" ? fr : en) || (locale === "fr" ? en : fr) || "—";
  const yesNo = (value: boolean) => (value ? text.yes : text.no);
  const trailLabel = locale === "fr" ? "Sentier" : "Trail";
  const noTrails = locale === "fr" ? "Aucun sentier à afficher." : "No trails to display.";

  const columns = [
    { show: true, label: trailLabel, cell: (t: (typeof display.trails)[number]) => <span className="font-medium">{localized(t.trailEn, t.trailFr)}</span> },
    { show: display.showStatus, label: text.reportStatus, cell: (t: (typeof display.trails)[number]) => (t.effectiveAt ? localized(t.statusEn, t.statusFr) : "—") },
    {
      show: display.showComments,
      label: text.conditionLabels,
      cell: (t: (typeof display.trails)[number]) =>
        t.conditions.length > 0 ? t.conditions.map((c) => localized(c.en, c.fr)).join(", ") : "—",
    },
    { show: display.showDescription, label: text.displayDescriptionField, cell: (t: (typeof display.trails)[number]) => t.description || "—" },
    {
      show: display.showLastUpdated,
      label: text.lastUpdated,
      cell: (t: (typeof display.trails)[number]) => (t.effectiveAt ? <LocalTimestamp value={new Date(t.effectiveAt)} /> : "—"),
    },
    { show: display.showDifficulty, label: text.trailDifficulty, cell: (t: (typeof display.trails)[number]) => text[t.difficulty] },
    { show: display.showDogsAllowed, label: text.dogsAllowed, cell: (t: (typeof display.trails)[number]) => yesNo(t.dogsAllowed) },
    { show: display.showBikesAllowed, label: text.bikesAllowed, cell: (t: (typeof display.trails)[number]) => yesNo(t.bikesAllowed) },
  ].filter((column) => column.show);

  return (
    <main className="min-h-screen bg-stone-50 px-5 py-12 text-stone-900">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-semibold tracking-tight">{localized(display.nameEn, display.nameFr)}</h1>
        {display.trails.length === 0 ? (
          <p className="mt-6 text-stone-600">{noTrails}</p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-100 text-xs uppercase tracking-wide text-stone-600">
                <tr>
                  {columns.map((column) => (
                    <th key={column.label} scope="col" className="px-4 py-3 font-semibold">{column.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {display.trails.map((trail, index) => (
                  <tr key={index}>
                    {columns.map((column) => (
                      <td key={column.label} className="px-4 py-3 align-top">{column.cell(trail)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
