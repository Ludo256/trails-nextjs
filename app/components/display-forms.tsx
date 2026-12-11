"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { updateDisplay } from "../actions/displays";
import { useLocale } from "./locale-provider";
import { Select } from "./select";
import { translations, type Locale } from "@/src/lib/translations";
import type { Display, DisplayActionState, DisplayField } from "@/src/services/displays/displays";
import type { Trail } from "@/src/services/trails/trails";

const initialState: DisplayActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60";
const smallButtonClass = "rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40";

function trailName(trail: Trail, locale: Locale) {
  return trail[locale] || trail[locale === "en" ? "fr" : "en"] || "—";
}

function Feedback({ state, deleted }: { state: DisplayActionState; deleted?: boolean }) {
  const text = translations[useLocale()];
  const messages = {
    idle: "", success: deleted ? text.displayDeleted : text.displaySaved, invalid: text.displayInvalid,
    forbidden: text.displayForbidden, conflict: text.displayConflict, error: text.displayError,
  };
  if (state.status === "idle") return null;
  return <p role={state.status === "success" ? "status" : "alert"} className={`mt-3 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>{messages[state.status]}</p>;
}

function displayLabel(display: Display, locale: Locale) {
  return (locale === "fr" ? display.fr : display.en) || display.en || display.fr || "";
}

function DisplayForm({ tenantId, languages, trails, display, canSave, onDirty, onSaved }: {
  tenantId: string; languages: Locale[]; trails: Trail[]; display?: Display; canSave: boolean;
  onDirty: () => void; onSaved: (displayId?: string) => void;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const byId = new Map(trails.map((trail) => [trail.id, trail]));
  const [names, setNames] = useState<Record<Locale, string>>({ en: display?.en ?? "", fr: display?.fr ?? "" });
  const [flags, setFlags] = useState<Record<DisplayField, boolean>>({
    showStatus: display?.showStatus ?? true, showComments: display?.showComments ?? false,
    showDescription: display?.showDescription ?? false, showLastUpdated: display?.showLastUpdated ?? true,
    showDifficulty: display?.showDifficulty ?? false, showDogsAllowed: display?.showDogsAllowed ?? false,
    showBikesAllowed: display?.showBikesAllowed ?? false,
  });
  const [isPublic, setIsPublic] = useState(display?.isPublic ?? true);
  const [trailIds, setTrailIds] = useState(() => (display?.trailIds ?? []).filter((id) => byId.has(id)));
  const [state, action, pending] = useActionState(updateDisplay, initialState);
  useEffect(() => {
    if (state.status === "success") onSaved(state.displayId);
  }, [state, onSaved]);

  const flagLabels: Record<DisplayField, string> = {
    showStatus: text.reportStatus, showComments: text.conditionLabels, showDescription: text.displayDescriptionField,
    showLastUpdated: text.lastUpdated, showDifficulty: text.trailDifficulty,
    showDogsAllowed: text.dogsAllowed, showBikesAllowed: text.bikesAllowed,
  };
  const available = trails.filter((trail) => !trailIds.includes(trail.id));

  function changeTrails(next: string[]) {
    onDirty();
    setTrailIds(next);
  }
  function move(index: number, offset: number) {
    const next = [...trailIds];
    [next[index], next[index + offset]] = [next[index + offset]!, next[index]!];
    changeTrails(next);
  }

  return <form action={action} className="mt-4 space-y-5">
    <input type="hidden" name="kind" value="save" />
    <input type="hidden" name="tenantId" value={tenantId} />
    <input type="hidden" name="id" value={display?.id ?? ""} />
    {trailIds.map((id) => <input key={id} type="hidden" name="trailIds" value={id} />)}
    <div className="grid gap-4 sm:grid-cols-2">
      {(["en", "fr"] as const).map((language) => <label key={language} className="flex flex-col gap-1 text-sm font-medium">
        {text.displayName} ({language === "en" ? text.english : text.french}) {languages.includes(language) && `— ${text.trailRequired}`}
        <input className={inputClass} name={language} value={names[language]} maxLength={120} required={languages.includes(language)} disabled={!canSave}
          onChange={(event) => { onDirty(); setNames((current) => ({ ...current, [language]: event.target.value })); }} />
      </label>)}
    </div>
    <div>
      <p className="text-sm font-medium">{text.displayUrl}</p>
      {display ? <>
        <p className="mt-1"><code className="rounded bg-stone-100 px-2 py-1 text-sm break-all">/displays/{display.publicId}</code></p>
          <p className="mt-1 text-sm text-stone-600">{text.displayUrlHint}</p>
      </> : <p className="mt-1 text-sm text-stone-600">{text.displayUrlNew}</p>}
    </div>
    <fieldset disabled={!canSave}>
        <legend className="text-sm font-medium">{text.displayVisibility}</legend>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" name="isPublic" value="yes" checked={isPublic}
            onChange={(event) => { onDirty(); setIsPublic(event.target.checked); }} />
          {text.displayPublic}
        </label>
        <p className="mt-1 text-sm text-stone-600">{text.displayVisibilityHint}</p>
    </fieldset>
    <fieldset disabled={!canSave}>
      <legend className="text-sm font-medium">{text.displayShow}</legend>
      <p className="mt-1 text-sm text-stone-600">{text.displayShowHint}</p>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        {(Object.keys(flagLabels) as DisplayField[]).map((field) => <label key={field} className="flex items-center gap-2 text-sm">
          <input type="checkbox" name={field} value="yes" checked={flags[field]}
            onChange={(event) => { onDirty(); setFlags((current) => ({ ...current, [field]: event.target.checked })); }} />
          {flagLabels[field]}
        </label>)}
      </div>
    </fieldset>
    <div>
      <h5 className="text-sm font-medium">{text.displayTrails}</h5>
      {trailIds.length ? <ol className="mt-2 max-w-xl divide-y divide-stone-200 rounded-lg border border-stone-200">
        {trailIds.map((id, index) => {
          const trail = byId.get(id);
          const label = trail ? trailName(trail, locale) : "—";
          return <li key={id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 break-words">{label}</span>
            {canSave && <span className="flex shrink-0 gap-1">
              <button type="button" className={smallButtonClass} disabled={index === 0} aria-label={`${text.displayMoveUp}: ${label}`} onClick={() => move(index, -1)}>↑</button>
              <button type="button" className={smallButtonClass} disabled={index === trailIds.length - 1} aria-label={`${text.displayMoveDown}: ${label}`} onClick={() => move(index, 1)}>↓</button>
              <button type="button" className={smallButtonClass} aria-label={`${text.displayRemoveTrail}: ${label}`} onClick={() => changeTrails(trailIds.filter((item) => item !== id))}>{text.displayRemoveTrail}</button>
            </span>}
          </li>;
        })}
      </ol> : <p className="mt-2 text-sm text-stone-600">{text.displayTrailsEmpty}</p>}
      {canSave && (available.length ? <label className="mt-3 flex max-w-xl flex-col gap-1 text-sm font-medium">{text.displayAddTrail}
        <Select value="" onValueChange={(value) => { if (value) changeTrails([...trailIds, value]); }} options={[
          { value: "", label: text.displayAddTrailChoose },
          ...available.map((trail) => ({ value: trail.id, label: trailName(trail, locale) })),
        ]} />
      </label> : <p className="mt-3 text-sm text-stone-600">{text.displayNoTrailsAvailable}</p>)}
    </div>
    {canSave && <button type="submit" className={buttonClass} disabled={pending}>{pending ? text.saving : text.displaySave}</button>}
    <Feedback state={state} />
  </form>;
}

function DeleteDisplayForm({ tenantId, display, onDeleted }: { tenantId: string; display: Display; onDeleted: () => void }) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateDisplay, initialState);
  useEffect(() => {
    if (state.status === "success") onDeleted();
  }, [state, onDeleted]);
  return <form action={action} className="mt-6 border-t border-stone-200 pt-4" onSubmit={(event) => { if (!window.confirm(text.displayDeleteConfirm)) event.preventDefault(); }}>
    <input type="hidden" name="kind" value="delete" />
    <input type="hidden" name="tenantId" value={tenantId} />
    <input type="hidden" name="id" value={display.id} />
    <button type="submit" className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" disabled={pending}>{pending ? text.saving : text.displayDelete}</button>
    <Feedback state={state} deleted />
  </form>;
}

export function DisplayModule({ tenantId, languages, displays, trails, canCreate, canUpdate, canDelete }: {
  tenantId: string; languages: Locale[]; displays: Display[]; trails: Trail[]; canCreate: boolean; canUpdate: boolean; canDelete: boolean;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const [selectedId, setSelectedId] = useState<string | null>(() => displays[0]?.id ?? null);
  const [creating, setCreating] = useState(() => canCreate && displays.length === 0);
  const dirty = useRef(false);
  const markDirty = useCallback(() => { dirty.current = true; }, []);
  const selected = creating ? undefined : displays.find((display) => display.id === selectedId) ?? displays[0];

  const handleSaved = useCallback((displayId?: string) => {
    dirty.current = false;
    if (displayId) {
      setSelectedId(displayId);
      setCreating(false);
    }
  }, []);
  const handleDeleted = useCallback(() => {
    dirty.current = false;
    setSelectedId(null);
  }, []);

  function navigate(id: string | null, create: boolean) {
    if (creating === create && selected?.id === id) return;
    if (dirty.current && !window.confirm(text.displayUnsaved)) return;
    dirty.current = false;
    setSelectedId(id);
    setCreating(create);
  }

  return <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
    <aside aria-label={text.displayList} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-lg font-semibold">{text.displayList}</h4>
        {canCreate && <button type="button" className={buttonClass} onClick={() => navigate(null, true)}>{text.displayAdd}</button>}
      </div>
      {displays.length ? <ul className="mt-3 space-y-1">
        {displays.map((display) => <li key={display.id}>
          <button type="button" aria-current={!creating && selected?.id === display.id ? "true" : undefined}
            onClick={() => navigate(display.id, false)}
            className={`w-full rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-emerald-700 ${!creating && selected?.id === display.id ? "bg-emerald-100 font-semibold text-emerald-950" : "text-stone-700 hover:bg-stone-100"}`}>
            <span className="block break-words">{displayLabel(display, locale)}</span>
            <span className="block text-xs font-normal text-stone-600">
              {display.isPublic ? text.displayPublic : text.displayInternal} · {text.displayTrailCount.replace("{count}", String(display.trailIds.length))}
            </span>
          </button>
        </li>)}
      </ul> : <p className="mt-3 text-sm text-stone-600">{text.displayNone}</p>}
    </aside>
    <section aria-label={text.displayDetails} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      {creating ? <>
        <h4 className="text-lg font-semibold">{text.displayAdd}</h4>
        <DisplayForm key="new" tenantId={tenantId} languages={languages} trails={trails} canSave={canCreate} onDirty={markDirty} onSaved={handleSaved} />
      </> : selected ? <>
        <h4 className="text-lg font-semibold break-words">{displayLabel(selected, locale)}</h4>
        <DisplayForm key={selected.id} tenantId={tenantId} languages={languages} trails={trails} display={selected} canSave={canUpdate} onDirty={markDirty} onSaved={handleSaved} />
        {canDelete && <DeleteDisplayForm key={`delete-${selected.id}`} tenantId={tenantId} display={selected} onDeleted={handleDeleted} />}
      </> : <p className="text-stone-600">{text.displaySelect}</p>}
    </section>
  </div>;
}
