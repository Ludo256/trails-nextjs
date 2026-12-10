"use client";

import { useActionState, useState } from "react";
import { updateCustomRole } from "../actions/organizations";
import { useLocale } from "./locale-provider";
import { permissionActions, permissionGroups, type Permission } from "@/src/lib/role-permissions";
import { translations, type Locale } from "@/src/lib/translations";
import type { RoleActionState } from "@/src/lib/custom-roles";
import type { CustomRole } from "@/src/lib/organizations";

const initialState: RoleActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60";

function Feedback({ state }: { state: RoleActionState }) {
  const text = translations[useLocale()];
  if (state.status === "idle") return null;
  const messages = {
    success: text.roleSaved, invalid: text.roleInvalid, forbidden: text.organizationForbidden,
    conflict: text.roleConflict, error: text.organizationError,
  };
  return <p role={state.status === "success" ? "status" : "alert"} className={`mt-2 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>{messages[state.status]}</p>;
}

function RoleForm({ tenantId, languages, role, onCancel }: { tenantId: string; languages: Locale[]; role?: CustomRole; onCancel: () => void }) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateCustomRole, initialState);
  const groups = { trails: text.trails, reports: text.conditionsReports, trail_statuses: text.reportStatuses, trail_conditions: text.commentLabels, displays: text.displays };
  const actions = { create: text.permissionCreate, update: text.permissionUpdate, delete: text.permissionDelete };
  return <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-4">
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value="roleSave" />
      <input type="hidden" name="tenantId" value={tenantId} />
      {role && <input type="hidden" name="id" value={role.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {(["en", "fr"] as const).map((language) => <label key={language} className="flex flex-col gap-1 text-sm font-medium">
          {text.name} ({language === "en" ? text.english : text.french}) {languages.includes(language) && `— ${text.trailRequired}`}
          <input name={language} className={inputClass} defaultValue={role?.[language] ?? ""} maxLength={120} required={languages.includes(language)} />
        </label>)}
      </div>
      <fieldset>
        <legend className="font-semibold">{text.rolePermissions}</legend>
        <p className="mt-1 text-sm text-stone-600">{text.reportPermissionsFuture}</p>
        <div className="mt-3 space-y-3">
          {permissionGroups.map((group) => <fieldset key={group} className="rounded-lg border border-stone-200 p-3">
            <legend className="px-1 text-sm font-medium">{groups[group]}</legend>
            <div className="flex flex-wrap gap-5">
              {permissionActions.map((actionName) => {
                const permission: Permission = `${group}_${actionName}`;
                return <label key={permission} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="permissions" value={permission} defaultChecked={role?.[permission] ?? false} />
                  {actions[actionName]}
                </label>;
              })}
            </div>
          </fieldset>)}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button className={buttonClass} disabled={pending}>{pending ? text.saving : text.roleSave}</button>
        <button type="button" className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium" onClick={onCancel}>{text.cancel}</button>
      </div>
    </form>
    <Feedback state={state} />
  </div>;
}

function RoleRow({ tenantId, languages, role }: { tenantId: string; languages: Locale[]; role: CustomRole }) {
  const locale = useLocale();
  const text = translations[locale];
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(updateCustomRole, initialState);
  return <li className="rounded-xl border border-stone-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-medium">{role[locale] || role[locale === "en" ? "fr" : "en"] || "—"}</p>
        {languages.some((language) => !role[language]?.trim()) && <p className="text-sm text-amber-800">{text.trailMissingTranslation}</p>}
      </div>
      <div className="flex gap-2">
        <button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-sm" onClick={() => setEditing(!editing)}>{editing ? text.cancel : text.reportOptionEdit}</button>
        <form action={action} onSubmit={(event) => { if (!window.confirm(text.roleDeleteConfirm)) event.preventDefault(); }}>
          <input type="hidden" name="kind" value="roleDelete" />
          <input type="hidden" name="tenantId" value={tenantId} />
          <input type="hidden" name="id" value={role.id} />
          <button className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-800 disabled:opacity-60" disabled={pending}>{pending ? text.saving : text.roleDelete}</button>
        </form>
      </div>
    </div>
    {editing && <RoleForm tenantId={tenantId} languages={languages} role={role} onCancel={() => setEditing(false)} />}
    <Feedback state={state} />
  </li>;
}

export function CustomRoles({ tenantId, languages, roles }: { tenantId: string; languages: Locale[]; roles: CustomRole[] }) {
  const text = translations[useLocale()];
  const [adding, setAdding] = useState(false);
  return <div className="mt-4 max-w-3xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
    <p className="text-sm text-stone-600">{text.rolesDescription}</p>
    <button type="button" className={`${buttonClass} mt-4`} onClick={() => setAdding(!adding)}>{adding ? text.cancel : text.roleAdd}</button>
    {adding && <RoleForm tenantId={tenantId} languages={languages} onCancel={() => setAdding(false)} />}
    {roles.length ? <ul className="mt-4 space-y-2">{roles.map((role) => <RoleRow key={role.id} tenantId={tenantId} languages={languages} role={role} />)}</ul>
      : <p className="mt-4 text-sm text-stone-600">{text.rolesEmpty}</p>}
  </div>;
}
