"use client";

import { useActionState } from "react";
import { updateReportOption } from "../actions/organizations";
import type { ReportOption, ReportOptionActionState } from "@/src/lib/organizations";
import { translations, type Locale } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";

const initialState: ReportOptionActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

function Feedback({ state }: { state: ReportOptionActionState }) {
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
  option?: ReportOption;
}) {
  const text = translations[useLocale()];
  return (
    <>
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
    </>
  );
}

function OptionEditor({
  tenantId,
  type,
  languages,
  option,
}: {
  tenantId: string;
  type: ReportOption["type"];
  languages: Locale[];
  option?: ReportOption;
}) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateReportOption, initialState);
  return (
    <div className="rounded-xl border border-stone-200 p-4">
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="kind" value="reportOptionSave" />
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="optionType" value={type} />
        {option && <input type="hidden" name="id" value={option.id} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <OptionFields languages={languages} option={option} />
        </div>
        <button className={`${buttonClass} self-start`} disabled={pending}>
          {pending ? text.saving : option ? text.reportOptionSave : text.reportOptionAdd}
        </button>
      </form>
      {option && (
        <form
          action={action}
          onSubmit={(event) => {
            if (!window.confirm(text.confirmDeleteReportOption)) event.preventDefault();
          }}
          className="mt-3"
        >
          <input type="hidden" name="kind" value="reportOptionDelete" />
          <input type="hidden" name="tenantId" value={tenantId} />
          <input type="hidden" name="optionType" value={type} />
          <input type="hidden" name="id" value={option.id} />
          <button
            className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60"
            disabled={pending}
          >
            {text.reportOptionDelete}
          </button>
        </form>
      )}
      <Feedback state={state} />
    </div>
  );
}

function OptionGroup({
  tenantId,
  type,
  options,
  languages,
  canManage,
}: {
  tenantId: string;
  type: ReportOption["type"];
  options: ReportOption[];
  languages: Locale[];
  canManage: boolean;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const title = type === "status" ? text.reportStatuses : text.commentLabels;
  const localize = (option: ReportOption) => option[locale] || option[locale === "en" ? "fr" : "en"] || "—";
  const groupOptions = options.filter((option) => option.type === type);

  return (
    <section aria-labelledby={`${type}-options-heading`}>
      <h5 id={`${type}-options-heading`} className="font-semibold">{title}</h5>
      <ul className="mt-3 space-y-3">
        {groupOptions.map((option) => (
          <li key={option.id}>
            {canManage ? (
              <OptionEditor tenantId={tenantId} type={type} languages={languages} option={option} />
            ) : (
              <p className="rounded-xl border border-stone-200 px-4 py-3">{localize(option)}</p>
            )}
          </li>
        ))}
      </ul>
      {groupOptions.length === 0 && <p className="mt-2 text-sm text-stone-600">{text.reportOptionsEmpty}</p>}
      {canManage && (
        <div className="mt-3">
          <h6 className="mb-2 text-sm font-semibold">{text.reportOptionAdd}</h6>
          <OptionEditor tenantId={tenantId} type={type} languages={languages} />
        </div>
      )}
    </section>
  );
}

export function ReportOptions({
  tenantId,
  languages,
  options,
  canManage,
}: {
  tenantId: string;
  languages: Locale[];
  options: ReportOption[];
  canManage: boolean;
}) {
  const text = translations[useLocale()];
  const missingTranslation = options.some((option) =>
    languages.some((language) => !option[language]?.trim()),
  );
  return (
    <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h4 className="text-lg font-semibold">{text.reportOptions}</h4>
      <p className="mt-1 text-sm text-stone-600">{text.reportOptionsDescription}</p>
      {missingTranslation && (
        <p role="status" className="mt-3 text-sm font-medium text-amber-800">{text.reportOptionMissingTranslation}</p>
      )}
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <OptionGroup tenantId={tenantId} type="status" options={options} languages={languages} canManage={canManage} />
        <OptionGroup tenantId={tenantId} type="condition" options={options} languages={languages} canManage={canManage} />
      </div>
    </div>
  );
}
