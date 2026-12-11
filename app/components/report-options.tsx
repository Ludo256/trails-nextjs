"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { updateTrailOption } from "../actions/trails/options";
import type { TrailOption } from "@/src/services/trails/trail-options";
import type { TrailOptionActionState } from "@/src/services/trails/trail-options";
import { translations, type Locale } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";

const initialState: TrailOptionActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

function Feedback({ state }: { state: TrailOptionActionState }) {
  const text = translations[useLocale()];
  if (state.status === "idle") return null;
  const messages = {
    success: text.reportOptionSaved,
    invalid: text.reportOptionInvalid,
    forbidden: text.organizationForbidden,
    conflict: text.reportOptionDeleteConflict,
    error: text.reportOptionError,
  };
  return (
    <p
      role={state.status === "success" ? "status" : "alert"}
      className={`mt-2 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}
    >
      {messages[state.status]}
    </p>
  );
}

function OptionFields({
  languages,
  option,
}: {
  languages: Locale[];
  option?: TrailOption;
}) {
  const text = translations[useLocale()];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(["en", "fr"] as const).map((language) => (
        <label key={language} className="flex flex-col gap-1 text-sm font-medium">
          <span>
            {language === "en" ? text.english : text.french}
            {languages.includes(language) && <span className="ml-1 text-stone-500">({text.trailRequired})</span>}
          </span>
          <input
            className={inputClass}
            name={language}
            defaultValue={option?.[language] ?? ""}
            maxLength={120}
            required={languages.includes(language)}
          />
        </label>
      ))}
    </div>
  );
}

function OptionForm({
  tenantId,
  type,
  languages,
  option,
  onCancel,
}: {
  tenantId: string;
  type: TrailOption["type"];
  languages: Locale[];
  option?: TrailOption;
  onCancel: () => void;
}) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateTrailOption, initialState);
  return (
    <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="kind" value="reportOptionSave" />
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="optionType" value={type} />
        {option && <input type="hidden" name="id" value={option.id} />}
        <OptionFields languages={languages} option={option} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonClass} disabled={pending}>
            {pending ? text.saving : option ? text.reportOptionSave : text.reportOptionAdd}
          </button>
          <button type="button" className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium" onClick={onCancel}>
            {text.cancel}
          </button>
        </div>
      </form>
      <Feedback state={state} />
    </div>
  );
}

function OptionRow({
  tenantId,
  type,
  languages,
  option,
  canUpdate,
  canDelete,
}: {
  tenantId: string;
  type: TrailOption["type"];
  languages: Locale[];
  option: TrailOption;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(updateTrailOption, initialState);
  const label = option[locale] || option[locale === "en" ? "fr" : "en"] || "—";
  const missingTranslation = languages.some((language) => !option[language]?.trim());

  return (
    <li className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{label}</p>
          {missingTranslation && <p className="mt-1 text-xs font-medium text-amber-800">{text.reportOptionMissingTranslation}</p>}
        </div>
        {(canUpdate || canDelete) && (
          <div className="flex items-center gap-2">
            {canUpdate && <button type="button" className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium hover:bg-stone-50" onClick={() => setEditing(!editing)}>
              {editing ? text.cancel : text.reportOptionEdit}
            </button>}
            {canDelete && <form
              action={action}
              onSubmit={(event) => {
                if (!window.confirm(text.confirmDeleteReportOption)) event.preventDefault();
              }}
            >
              <input type="hidden" name="kind" value="reportOptionDelete" />
              <input type="hidden" name="tenantId" value={tenantId} />
              <input type="hidden" name="optionType" value={type} />
              <input type="hidden" name="id" value={option.id} />
              <button
                type="submit"
                className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60"
                disabled={pending}
              >
                {text.reportOptionDelete}
              </button>
            </form>}
          </div>
        )}
      </div>
      {editing && <OptionForm tenantId={tenantId} type={type} languages={languages} option={option} onCancel={() => setEditing(false)} />}
      <Feedback state={state} />
    </li>
  );
}

function optionsHref(
  tenantId: string,
  type: TrailOption["type"],
  query: string,
  missingTranslations: boolean,
  page: number,
) {
  const params = new URLSearchParams({
    module: "organization",
    organization: tenantId,
    section: "report-options",
    optionType: type,
  });
  if (query) params.set("q", query);
  if (missingTranslations) params.set("missing", "1");
  if (page > 1) params.set("page", String(page));
  return `/dashboard?${params}`;
}

export function ReportOptions({
  tenantId,
  languages,
  options,
  canCreate,
  canUpdate,
  canDelete,
  canReadStatus,
  canReadCondition,
  selectedType,
  query,
  missingTranslations,
  page,
  pageSize,
  pageCount,
  total,
  counts,
}: {
  tenantId: string;
  languages: Locale[];
  options: TrailOption[];
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canReadStatus: boolean;
  canReadCondition: boolean;
  selectedType: TrailOption["type"];
  query: string;
  missingTranslations: boolean;
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
  counts: { status: number; condition: number };
}) {
  const locale = useLocale();
  const text = translations[locale];
  const [adding, setAdding] = useState(false);
  const title = selectedType === "status" ? text.reportStatuses : text.commentLabels;
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const rangeLabel = text.reportOptionRange
    .replace("{start}", String(start))
    .replace("{end}", String(end))
    .replace("{total}", String(total));
  const pageLabel = text.reportOptionPage
    .replace("{page}", String(page))
    .replace("{total}", String(pageCount));

  return (
    <div className="mt-4 max-w-4xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <p className="mb-4 text-sm text-stone-600">{text.reportOptionsDescription}</p>
      <nav aria-label={text.reportOptionTypes} className="flex flex-wrap gap-2 border-b border-stone-200 pb-3">
        {(["status", "condition"] as const).filter((type) => type === "status" ? canReadStatus : canReadCondition).map((type) => (
          <Link
            key={type}
            href={optionsHref(tenantId, type, query, missingTranslations, 1)}
            aria-current={type === selectedType ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${type === selectedType ? "bg-emerald-100 text-emerald-950" : "text-stone-600 hover:bg-stone-100"}`}
          >
            {type === "status" ? text.reportStatuses : text.commentLabels} ({counts[type]})
          </Link>
        ))}
      </nav>

      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="module" value="organization" />
        <input type="hidden" name="organization" value={tenantId} />
        <input type="hidden" name="section" value="report-options" />
        <input type="hidden" name="optionType" value={selectedType} />
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm font-medium">
          {text.searchReportOptions}
          <input className={inputClass} name="q" defaultValue={query} maxLength={100} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="missing" value="1" defaultChecked={missingTranslations} />
          {text.filterMissingTranslations}
        </label>
        <button type="submit" className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold hover:bg-stone-50">{text.search}</button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-lg font-semibold">{title}</h4>
        <div className="flex items-center gap-3">
          <span className="text-sm text-stone-600">{rangeLabel}</span>
          {canCreate && (
            <button type="button" className={buttonClass} onClick={() => setAdding(!adding)}>
              {adding ? text.cancel : text.reportOptionAdd}
            </button>
          )}
        </div>
      </div>
      {adding && canCreate && <OptionForm tenantId={tenantId} type={selectedType} languages={languages} onCancel={() => setAdding(false)} />}
      {options.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {options.map((option) => (
            <OptionRow key={option.id} tenantId={tenantId} type={selectedType} languages={languages} option={option} canUpdate={canUpdate} canDelete={canDelete} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-600">
          {query || missingTranslations ? text.reportOptionsNoMatches : text.reportOptionsEmpty}
        </p>
      )}
      {pageCount > 1 && (
        <nav aria-label={text.reportOptionPagination} className="mt-5 flex items-center justify-between border-t border-stone-200 pt-4">
          {page > 1 ? (
            <Link className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium" href={optionsHref(tenantId, selectedType, query, missingTranslations, page - 1)}>{text.previous}</Link>
          ) : <span />}
          <span aria-live="polite" className="text-sm text-stone-600">{pageLabel}</span>
          {page < pageCount ? (
            <Link className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium" href={optionsHref(tenantId, selectedType, query, missingTranslations, page + 1)}>{text.next}</Link>
          ) : <span />}
        </nav>
      )}
    </div>
  );
}
