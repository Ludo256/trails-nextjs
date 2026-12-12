"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { createTrailConditionUpdate } from "../actions/trails/condition-updates";
import { LocalTimestamp } from "./local-timestamp";
import type {
  ConditionTagOperation,
  TrailConditionUpdate,
  TrailConditionUpdateActionState,
  TrailConditionUpdateData,
} from "@/src/services/trails/trail-condition-updates";
import type { TrailOptionLabel } from "@/src/services/trails/trail-options";
import { translations, type Locale } from "@/src/lib/translations";
import { useLocale } from "./locale-provider";

const initialState: TrailConditionUpdateActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

function labelFor(value: Pick<TrailOptionLabel, "en" | "fr">, locale: Locale) {
  return value[locale] || value[locale === "en" ? "fr" : "en"] || "—";
}

type ReportTrail = TrailConditionUpdateData["trails"][number];

function TrailTree({
  trails, selected, onlySelected, search, onToggle, disabled,
}: {
  trails: ReportTrail[];
  selected: Set<string>;
  onlySelected: boolean;
  search: string;
  onToggle: (id: string) => void;
  disabled: boolean;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const byId = new Map(trails.map((trail) => [trail.id, trail]));
  const included = new Set<string>();
  const query = search.trim().toLocaleLowerCase(locale);
  for (const trail of trails) {
    if (onlySelected && !selected.has(trail.id)) continue;
    if (query && ![trail.en, trail.fr].some((name) => name?.toLocaleLowerCase(locale).includes(query))) continue;
    let current: ReportTrail | undefined = trail;
    while (current && !included.has(current.id)) {
      included.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  const children = new Map<string | null, ReportTrail[]>();
  for (const trail of trails) {
    if (!included.has(trail.id)) continue;
    const parentId = trail.parentId && included.has(trail.parentId) ? trail.parentId : null;
    const siblings = children.get(parentId) ?? [];
    siblings.push(trail);
    children.set(parentId, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => labelFor(a, locale).localeCompare(labelFor(b, locale), locale) || a.id.localeCompare(b.id));
  }

  function renderBranch(parentId: string | null) {
    const siblings = children.get(parentId);
    if (!siblings?.length) return null;
    return (
      <ul className={parentId ? "ml-4 border-l border-stone-200 pl-2" : "space-y-1"}>
        {siblings.map((trail) => {
          const hasChildren = !!children.get(trail.id)?.length;
          const expanded = !!query || !collapsed.has(trail.id);
          const contextOnly = onlySelected && !selected.has(trail.id);
          return (
            <li key={trail.id}>
              <div className="flex items-start gap-1">
                {hasChildren ? (
                  <button type="button" aria-expanded={expanded}
                    aria-label={`${expanded ? text.trailCollapse : text.trailExpand}: ${labelFor(trail, locale)}`}
                    disabled={!!query}
                    onClick={() => setCollapsed((current) => {
                      const next = new Set(current);
                      if (next.has(trail.id)) next.delete(trail.id); else next.add(trail.id);
                      return next;
                    })}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100 disabled:opacity-50">
                    <span aria-hidden="true">{expanded ? "−" : "+"}</span>
                  </button>
                ) : <span className="w-8 shrink-0" />}
                {contextOnly ? (
                  <span className="px-2 py-1.5 text-sm text-stone-500">{labelFor(trail, locale)}</span>
                ) : (
                  <label className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-stone-100">
                    <input type="checkbox" className="mt-1 accent-emerald-800" checked={selected.has(trail.id)}
                      onChange={() => onToggle(trail.id)} disabled={disabled} />
                    <span className="break-words">{labelFor(trail, locale)}</span>
                  </label>
                )}
              </div>
              {expanded && renderBranch(trail.id)}
            </li>
          );
        })}
      </ul>
    );
  }

  if (!included.size) {
    return <p className="text-sm text-stone-600">{onlySelected ? text.noSelectedTrails : text.trailNoResults}</p>;
  }
  return renderBranch(null);
}

function ReportEntry({ report, current }: { report: TrailConditionUpdate; current: boolean }) {
  const locale = useLocale();
  const text = translations[locale];
  return (
    <li className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold">{current ? text.currentConditions : text.previousConditions}</h4>
        <span className="text-sm text-stone-600"><LocalTimestamp value={report.effectiveAt} /></span>
      </div>
      <p className="mt-2 font-medium">{labelFor({ en: report.statusEn, fr: report.statusFr }, locale)}</p>
      {report.conditionTags.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {report.conditionTags.map((condition) => (
            <li key={condition.id} className="rounded-full bg-emerald-50 px-3 py-1 text-sm text-emerald-900">
              {labelFor(condition, locale)}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-stone-600">{text.noConditionLabels}</p>}
    </li>
  );
}

export function TrailConditionUpdates({ tenantId, data }: { tenantId: string; data: TrailConditionUpdateData }) {
  const router = useRouter();
  const locale = useLocale();
  const text = translations[locale];
  const [state, action, pending] = useActionState(createTrailConditionUpdate, initialState);
  const [selected, setSelected] = useState<Set<string>>(() =>
    new Set(data.selectedTrail ? [data.selectedTrail.id] : []));
  const [search, setSearch] = useState("");
  const [statusId, setStatusId] = useState("");
  const [conditionOperation, setConditionTagOperation] = useState<ConditionTagOperation>("keep");
  const [checkedConditions, setCheckedConditions] = useState<Set<string>>(() => new Set());
  const [showFeedback, setShowFeedback] = useState(true);

  function changeSelection(next: Set<string>) {
    setSelected(next);
    setShowFeedback(false);
    if (next.size !== 1 && selected.size !== 1) return;
    const params = new URLSearchParams({ module: "trails", section: "conditions-reports", organization: tenantId });
    if (next.size === 1) params.set("trail", [...next][0]);
    router.replace(`/dashboard?${params}`, { scroll: false });
  }
  function toggleTrail(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    changeSelection(next);
  }
  const selectedTrail = selected.size === 1
    ? data.trails.find((trail) => selected.has(trail.id))
    : undefined;
  const historyReady = selectedTrail && data.selectedTrail?.id === selectedTrail.id;
  const countText = text.trailsSelectedCount.replace("{count}", String(selected.size));

  if (!data.trails.length) {
    return <p className="mt-5 rounded-xl border border-stone-200 bg-white p-5 text-stone-600">{text.noTrailsForReports}</p>;
  }

  return (
    <div className="mt-5 grid max-w-7xl gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
      <div className="min-w-0 space-y-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{text.selectedTrails}</h2>
            <p aria-live="polite" className="rounded-full bg-emerald-100 px-4 py-2 text-sm font-semibold text-emerald-950">{countText}</p>
          </div>
          <div className="mt-3 max-h-60 overflow-auto">
            <TrailTree trails={data.trails} selected={selected} onlySelected search="" onToggle={toggleTrail} disabled={pending} />
          </div>
          {selected.size > 0 && (
            <button type="button" onClick={() => changeSelection(new Set())} disabled={pending}
              className="mt-3 text-sm font-medium text-emerald-900 underline disabled:opacity-50">{text.clearSelection}</button>
          )}
        </div>

        <section aria-labelledby="all-trails-heading" className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="all-trails-heading" className="text-lg font-semibold">{text.allTrails}</h2>
            <button type="button" onClick={() => changeSelection(new Set(data.trails.map((trail) => trail.id)))}
              disabled={pending || selected.size === data.trails.length}
              className="text-sm font-medium text-emerald-900 underline disabled:opacity-50">{text.selectAllTrails}</button>
          </div>
          <p className="mt-1 text-sm text-stone-600">{text.selectTrailIndependently}</p>
          <label className="mt-4 flex max-w-md flex-col gap-1 text-sm font-medium">{text.trailSearch}
            <input type="search" className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={text.trailSearchPlaceholder} />
          </label>
          <div className="mt-3 max-h-96 overflow-auto">
            <TrailTree trails={data.trails} selected={selected} onlySelected={false} search={search} onToggle={toggleTrail} disabled={pending} />
          </div>
        </section>

      </div>
      <div className="min-w-0 space-y-6">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          {data.canCreate ? (
            <form action={action} onSubmit={() => setShowFeedback(true)}>
              <input type="hidden" name="tenantId" value={tenantId} />
              {[...selected].map((id) => <input key={id} type="hidden" name="trailIds" value={id} />)}
              <h2 className="text-lg font-semibold">{text.addTrailConditionUpdate}</h2>
              <p className="mt-1 text-sm font-semibold text-emerald-900" aria-live="polite">{countText}</p>
              <p className="mt-2 text-sm text-stone-600">{text.bulkReportHint}</p>
              <label className="mt-4 flex max-w-md flex-col gap-1 text-sm font-medium">
                {text.reportStatus}
                <select className={inputClass} name="statusId" value={statusId}
                  onChange={(event) => setStatusId(event.target.value)}>
                  <option value="">{text.keepCurrentStatus}</option>
                  {data.statuses.map((status) => <option key={status.id} value={status.id}>{labelFor(status, locale)}</option>)}
                </select>
              </label>
              {!data.statuses.length && <p className="mt-2 text-sm text-amber-900">{text.noStatusOptions}</p>}
              <label className="mt-4 flex max-w-md flex-col gap-1 text-sm font-medium">
                {text.conditionLabels}
                <select className={inputClass} name="conditionOperation" value={conditionOperation}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "keep" || value === "add" || value === "remove" || value === "replace") setConditionTagOperation(value);
                  }}>
                  <option value="keep">{text.keepConditionLabels}</option>
                  <option value="add">{text.addConditionLabels}</option>
                  <option value="remove">{text.removeConditionLabels}</option>
                  <option value="replace">{text.replaceConditionLabels}</option>
                </select>
              </label>
              {conditionOperation !== "keep" && (
                <fieldset className="mt-4">
                  <legend className="text-sm font-medium">{text.conditionLabels}</legend>
                  {data.conditionTags.length ? (
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                      {data.conditionTags.map((condition) => (
                        <li key={condition.id}>
                          <label className="flex items-start gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm">
                            <input className="mt-0.5 accent-emerald-800" type="checkbox" name="conditionIds" value={condition.id}
                              checked={checkedConditions.has(condition.id)} onChange={() => setCheckedConditions((current) => {
                                const next = new Set(current);
                                if (next.has(condition.id)) next.delete(condition.id); else next.add(condition.id);
                                return next;
                              })} />
                            <span>{labelFor(condition, locale)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-sm text-stone-600">{text.noConditionOptions}</p>}
                  {conditionOperation === "replace" && <p className="mt-2 text-sm text-stone-600">{text.replaceLabelsHint}</p>}
                </fieldset>
              )}
              <button type="submit" className={`${buttonClass} mt-5`} disabled={pending || !selected.size}>
                {pending ? text.saving : !statusId && conditionOperation === "keep"
                  ? text.confirmCurrentConditions : text.publishTrailConditionUpdate}
              </button>
              {showFeedback && !pending && state.status !== "idle" && (
                <p className={`mt-3 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}
                  role={state.status === "success" ? "status" : "alert"}>
                  {state.status === "success" ? text.reportsPublished.replace("{count}", String(state.count))
                    : state.status === "missingStatus" ? text.bulkMissingStatus
                    : state.status === "invalid" ? text.bulkReportInvalid
                    : state.status === "forbidden" ? text.reportForbidden
                    : state.status === "conflict" ? text.bulkReportConflict
                    : text.reportError}
                </p>
              )}
            </form>
          ) : <p className="text-sm text-stone-600">{text.reportCreateForbidden}</p>}
        </section>

        <section aria-labelledby="report-history-heading">
          <h2 id="report-history-heading" className="text-lg font-semibold">{text.reportHistory}</h2>
          {!selectedTrail ? (
            <p className="mt-3 rounded-xl border border-stone-200 bg-white p-5 text-stone-600">{text.selectOneForHistory}</p>
          ) : !historyReady ? (
            <p className="mt-3 text-sm text-stone-600">{text.loadingReportHistory}</p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{labelFor(selectedTrail, locale)}</h3>
                {selectedTrail.isPublic && <Link href={`/trails/${selectedTrail.id}`} className="text-sm font-medium text-emerald-900 underline">{text.openPublicTrail}</Link>}
              </div>
              {data.updates.length ? (
                <ol className="mt-3 space-y-3">
                  {data.updates.map((report, index) => <ReportEntry key={report.id} report={report} current={index === 0} />)}
                </ol>
              ) : <p className="mt-3 rounded-xl border border-stone-200 bg-white p-5 text-stone-600">{text.noTrailConditionUpdates}</p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
