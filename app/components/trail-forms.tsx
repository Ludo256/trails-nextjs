"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { updateTrail } from "../actions/trails";
import { useLocale } from "./locale-provider";
import { translations, type Locale } from "@/src/lib/translations";
import type { Trail, TrailActionState } from "@/src/lib/trails";
import type { TrailDifficulty } from "@/src/db/schema/trails";

const initialState: TrailActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60";
const difficulties: TrailDifficulty[] = ["easy", "moderate", "hard", "very_hard", "extreme"];

function trailName(trail: Trail, locale: Locale) {
  return trail[locale] || trail[locale === "en" ? "fr" : "en"] || "—";
}

function DifficultySymbol({ difficulty }: { difficulty: TrailDifficulty }) {
  return <svg aria-hidden="true" viewBox="0 0 42 18" className="inline-block h-5 w-12 align-middle">
    {difficulty === "easy" ? <circle cx="9" cy="9" r="7" fill="#15803d" /> :
      difficulty === "moderate" ? <rect x="2" y="2" width="14" height="14" fill="#1d4ed8" /> :
        Array.from({ length: difficulty === "hard" ? 1 : difficulty === "very_hard" ? 2 : 3 }, (_, i) =>
          <path key={i} d={`M${7 + i * 13} 1 L${13 + i * 13} 9 L${7 + i * 13} 17 L${1 + i * 13} 9 Z`} fill="#171717" />)}
  </svg>;
}

function Feedback({ state }: { state: TrailActionState }) {
  const text = translations[useLocale()];
  const messages = { idle: "", success: text.trailSaved, invalid: text.trailInvalid, forbidden: text.trailForbidden, conflict: text.trailConflict, error: text.trailError };
  if (state.status === "idle") return null;
  return <p role={state.status === "success" ? "status" : "alert"} className={`mt-3 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>{messages[state.status]}</p>;
}

function TrailForm({ tenantId, languages, trails, trail, onDirty, onSaved }: {
  tenantId: string; languages: Locale[]; trails: Trail[]; trail?: Trail;
  onDirty: () => void; onSaved: (trailId?: string) => void;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const [values, setValues] = useState({
    en: trail?.en ?? "", fr: trail?.fr ?? "", parentId: trail?.parentId ?? "",
    difficulty: trail?.difficulty ?? "easy", dogsAllowed: trail?.dogsAllowed ? "yes" : "no",
    bikesAllowed: trail?.bikesAllowed ? "yes" : "no", isPublic: trail?.isPublic ? "yes" : "no",
  });
  const [state, action, pending] = useActionState(updateTrail, initialState);
  useEffect(() => {
    if (state.status === "success") onSaved(state.trailId);
  }, [state, onSaved]);
  function setField(field: keyof typeof values, value: string) {
    onDirty();
    setValues((current) => ({ ...current, [field]: value }));
  }
  const excludedParents = new Set<string>();
  if (trail) {
    excludedParents.add(trail.id);
    let changed = true;
    while (changed) {
      changed = false;
      for (const candidate of trails) {
        if (candidate.parentId && excludedParents.has(candidate.parentId) && !excludedParents.has(candidate.id)) {
          excludedParents.add(candidate.id);
          changed = true;
        }
      }
    }
  }
  return <form action={action} className="mt-4 space-y-4">
    <input type="hidden" name="kind" value="save" />
    <input type="hidden" name="tenantId" value={tenantId} />
    <input type="hidden" name="id" value={trail?.id ?? ""} />
    <div className="grid gap-4 sm:grid-cols-2">
      {(["en", "fr"] as const).map((language) => <label key={language} className="flex flex-col gap-1 text-sm font-medium">
        {text.name} ({language === "en" ? text.english : text.french}) {languages.includes(language) && `— ${text.trailRequired}`}
        <input className={inputClass} name={language} value={values[language]} onChange={(event) => setField(language, event.target.value)} maxLength={120} required={languages.includes(language)} />
      </label>)}
      <label className="flex flex-col gap-1 text-sm font-medium">{text.trailParent}
        <select className={inputClass} name="parentId" value={values.parentId} onChange={(event) => setField("parentId", event.target.value)}>
          <option value="">{text.trailNoParent}</option>
          {trails.filter((item) => !excludedParents.has(item.id)).map((item) => <option key={item.id} value={item.id}>{trailName(item, locale)}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">{text.trailDifficulty}
        <select className={inputClass} name="difficulty" value={values.difficulty} onChange={(event) => setField("difficulty", event.target.value)}>
          {difficulties.map((difficulty) => <option key={difficulty} value={difficulty}>{text[difficulty]}</option>)}
        </select>
      </label>
      {(["dogsAllowed", "bikesAllowed"] as const).map((field) => <label key={field} className="flex flex-col gap-1 text-sm font-medium">{text[field]}
        <select className={inputClass} name={field} value={values[field]} onChange={(event) => setField(field, event.target.value)}>
          <option value="no">{text.no}</option><option value="yes">{text.yes}</option>
        </select>
      </label>)}
      <label className="flex flex-col gap-1 text-sm font-medium">{text.trailVisibility}
        <select className={inputClass} name="isPublic" value={values.isPublic} onChange={(event) => setField("isPublic", event.target.value)}>
          <option value="no">{text.trailPrivate}</option><option value="yes">{text.trailPublic}</option>
        </select>
      </label>
    </div>
    <p className="text-sm text-stone-600">{text.trailVisibilityHint}</p>
    <button className={buttonClass} disabled={pending}>{pending ? text.saving : text.trailSave}</button>
    <Feedback state={state} />
  </form>;
}

function ArchiveTrailForm({ tenantId, trail }: { tenantId: string; trail: Trail }) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateTrail, initialState);
  return <form action={action} className="mt-4" onSubmit={(event) => { if (!window.confirm(text.trailArchiveConfirm)) event.preventDefault(); }}>
    <input type="hidden" name="kind" value="archive" />
    <input type="hidden" name="tenantId" value={tenantId} />
    <input type="hidden" name="id" value={trail.id} />
    <button className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" disabled={pending}>{pending ? text.saving : text.trailArchive}</button>
    <Feedback state={state} />
  </form>;
}

export function TrailModule({ tenantId, languages, trails, canManage }: { tenantId: string; languages: Locale[]; trails: Trail[]; canManage: boolean }) {
  const locale = useLocale();
  const text = translations[locale];
  const [selectedId, setSelectedId] = useState<string | null>(() => (trails.find((trail) => !trail.parentId) ?? trails[0])?.id ?? null);
  const [creating, setCreating] = useState(() => canManage && trails.length === 0);
  const [created, setCreated] = useState(false);
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const dirty = useRef(false);
  const markDirty = useCallback(() => { dirty.current = true; }, []);
  const handleSaved = useCallback((trailId?: string) => {
    dirty.current = false;
    if (trailId) {
      setSelectedId(trailId);
      setCreating(false);
      setCreated(true);
      setSearch("");
      setCollapsed(new Set());
    }
  }, []);

  function navigate(id: string | null, create: boolean) {
    if (creating === create && selectedId === id) return;
    if (dirty.current && !window.confirm(text.trailUnsaved)) return;
    dirty.current = false;
    setCreated(false);
    setSelectedId(id);
    setCreating(create);
  }

  const selected = trails.find((trail) => trail.id === selectedId);
  const byId = new Map(trails.map((trail) => [trail.id, trail]));
  const selectedParent = selected?.parentId ? byId.get(selected.parentId) : undefined;
  const children = new Map<string | null, Trail[]>();
  const query = search.trim().toLocaleLowerCase(locale);
  const included = new Set<string>();
  for (const trail of trails) {
    if (query && ![trail.en, trail.fr].some((name) => name?.toLocaleLowerCase(locale).includes(query))) continue;
    let current: Trail | undefined = trail;
    while (current && !included.has(current.id)) {
      included.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  for (const trail of trails) {
    if (!included.has(trail.id)) continue;
    const parentId = trail.parentId && byId.has(trail.parentId) ? trail.parentId : null;
    const siblings = children.get(parentId) ?? [];
    siblings.push(trail);
    children.set(parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort((a, b) => trailName(a, locale).localeCompare(trailName(b, locale), locale));

  function renderBranch(parentId: string | null) {
    const siblings = children.get(parentId);
    if (!siblings?.length) return null;
    return <ul className={parentId ? "ml-4 border-l border-stone-200 pl-2" : "space-y-1"}>
      {siblings.map((trail) => {
        const hasChildren = !!children.get(trail.id)?.length;
        const expanded = !!query || !collapsed.has(trail.id);
        const incomplete = languages.some((language) => !trail[language]?.trim());
        return <li key={trail.id}>
          <div className="flex items-start gap-1">
            {hasChildren ? <button type="button" aria-expanded={expanded}
              aria-label={`${expanded ? text.trailCollapse : text.trailExpand}: ${trailName(trail, locale)}`}
              disabled={!!query}
              onClick={() => setCollapsed((current) => {
                const next = new Set(current);
                if (next.has(trail.id)) next.delete(trail.id); else next.add(trail.id);
                return next;
              })}
              className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100 disabled:opacity-50">
              <span aria-hidden="true">{expanded ? "−" : "+"}</span>
            </button> : <span className="w-8 shrink-0" />}
            <button type="button" aria-current={!creating && selectedId === trail.id ? "true" : undefined}
              onClick={() => navigate(trail.id, false)}
              className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-emerald-700 ${!creating && selectedId === trail.id ? "bg-emerald-100 font-semibold text-emerald-950" : "text-stone-700 hover:bg-stone-100"}`}>
              <span className="block break-words">{trailName(trail, locale)}</span>
              {incomplete && <span className="block text-xs font-medium text-amber-800">{text.trailMissingTranslation}</span>}
            </button>
          </div>
          {expanded && renderBranch(trail.id)}
        </li>;
      })}
    </ul>;
  }

  return <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
    <aside aria-label={text.trailTree} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <label className="flex flex-col gap-1 text-sm font-medium">{text.trailSearch}
        <input type="search" className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={text.trailSearchPlaceholder} />
      </label>
      {canManage && <button type="button" onClick={() => navigate(null, true)} className={`${buttonClass} mt-4 w-full`}>{text.trailCreate}</button>}
      <div className="mt-4 max-h-[60vh] overflow-auto">
        {trails.length === 0 ? <p className="text-sm text-stone-600">{text.trailEmpty}</p> :
          included.size === 0 ? <p className="text-sm text-stone-600">{text.trailNoResults}</p> : renderBranch(null)}
      </div>
    </aside>
    <section aria-label={text.trailDetails} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      {creating && canManage ? <>
        <h4 className="text-lg font-semibold">{text.trailCreate}</h4>
        <TrailForm key="create" tenantId={tenantId} languages={languages} trails={trails} onDirty={markDirty} onSaved={handleSaved} />
      </> : selected ? <>
        <h4 className="text-lg font-semibold">{trailName(selected, locale)}</h4>
        {created && <p role="status" className="mt-2 text-sm text-emerald-800">{text.trailSaved}</p>}
        {languages.some((language) => !selected[language]?.trim()) && <p className="mt-1 text-sm font-medium text-amber-800">{text.trailMissingTranslation}</p>}
        <p className="mt-2 text-sm text-stone-600">{text.trailParent}: {selectedParent ? trailName(selectedParent, locale) : text.trailNoParent}</p>
        <p className="mt-2 text-sm"><DifficultySymbol difficulty={selected.difficulty} /> {text[selected.difficulty]}</p>
        <p className="mt-2 text-sm text-stone-600">{text.dogsAllowed}: {selected.dogsAllowed ? text.yes : text.no} · {text.bikesAllowed}: {selected.bikesAllowed ? text.yes : text.no} · {selected.isPublic ? text.trailPublic : text.trailPrivate}</p>
        {canManage && <>
          <h5 className="mt-5 border-t border-stone-200 pt-4 font-medium">{text.trailEdit}</h5>
          <TrailForm key={selected.id} tenantId={tenantId} languages={languages} trails={trails} trail={selected} onDirty={markDirty} onSaved={handleSaved} />
          <ArchiveTrailForm tenantId={tenantId} trail={selected} />
        </>}
      </> : <p className="text-stone-600">{trails.length ? text.trailSelect : text.trailEmpty}</p>}
    </section>
  </div>;
}
