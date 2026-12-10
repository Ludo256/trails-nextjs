"use client";

import { useActionState, useState } from "react";
import { updateCustomRole } from "../actions/organizations";
import { useLocale } from "./locale-provider";
import { permissionActions, permissionGroups, type Permission, type PermissionAction, type PermissionGroup } from "@/src/lib/role-permissions";
import { locales, translations, type Locale } from "@/src/lib/translations";
import type { RoleActionState } from "@/src/services/roles";
import type { CustomRole } from "@/src/services/organizations";

const initialState: RoleActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60";

function permissionLabels(text: (typeof translations)[Locale]) {
  const groups: Record<PermissionGroup, string> = { trails: text.trails, reports: text.conditionsReports, trail_statuses: text.reportStatuses, trail_conditions: text.commentLabels, displays: text.displays };
  const actions: Record<PermissionAction, string> = { create: text.permissionCreate, update: text.permissionUpdate, delete: text.permissionDelete };
  return { groups, actions };
}

function Feedback({ state }: { state: RoleActionState }) {
  const text = translations[useLocale()];
  if (state.status === "idle") return null;
  const messages = {
    success: text.roleSaved, invalid: text.roleInvalid, forbidden: text.organizationForbidden,
    conflict: text.roleConflict, error: text.organizationError,
  };
  return <p role={state.status === "success" ? "status" : "alert"} className={`mt-2 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>{messages[state.status]}</p>;
}

function OwnerRole() {
  const text = translations[useLocale()];
  const { groups, actions } = permissionLabels(text);
  const languageNames: Record<Locale, string> = { en: text.english, fr: text.french };
  return <section aria-labelledby="owner-role-heading" className="mt-4 rounded-xl border border-stone-200 p-4">
    <h3 id="owner-role-heading" className="font-semibold">{text.owner}</h3>
    <p className="mt-1 text-sm text-stone-600">{text.ownerRoleDescription}</p>
    <dl className="mt-3 text-sm">
      {locales.map((locale) => <div key={locale} className="flex gap-2">
        <dt>{languageNames[locale]}:</dt>
        <dd>{translations[locale].owner}</dd>
      </div>)}
    </dl>
    <h4 className="mt-3 font-semibold">{text.rolePermissions}</h4>
    <p className="mt-1 text-sm text-stone-600">{text.reportPermissionsFuture}</p>
    <dl className="mt-3 space-y-2 text-sm">
      {permissionGroups.map((group) => <div key={group}>
        <dt className="font-medium">{groups[group]}</dt>
        <dd>{permissionActions.map((action) => actions[action]).join(", ")}</dd>
      </div>)}
      <div><dt className="font-medium">{text.roles}</dt><dd>{text.permissionAssignRoles}, {text.permissionManageRoles}</dd></div>
      <div><dt className="font-medium">{text.members}</dt><dd>{text.permissionManageMembers}</dd></div>
    </dl>
  </section>;
}

function RoleForm({ tenantId, languages, role, ownRole, onCancel }: { tenantId: string; languages: Locale[]; role?: CustomRole; ownRole?: boolean; onCancel: () => void }) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateCustomRole, initialState);
  const { groups, actions } = permissionLabels(text);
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
        <p className="mt-1 text-sm text-stone-600">{text.permissionGrantHint}</p>
        {ownRole && <p className="mt-1 text-sm text-stone-600">{text.ownRolePermissionsHint}</p>}
        <p className="mt-1 text-sm text-stone-600">{text.reportPermissionsFuture}</p>
        <div className="mt-3 space-y-3">
          {permissionGroups.map((group) => <fieldset key={group} className="rounded-lg border border-stone-200 p-3">
            <legend className="px-1 text-sm font-medium">{groups[group]}</legend>
            <div className="flex flex-wrap gap-5">
              {permissionActions.map((actionName) => {
                const permission: Permission = `${group}_${actionName}`;
                return <label key={permission} className="flex items-center gap-2 text-sm">
                  {ownRole && role?.[permission] && <input type="hidden" name="permissions" value={permission} />}
                  <input type="checkbox" name="permissions" value={permission} defaultChecked={role?.[permission] ?? false} disabled={ownRole} />
                  {actions[actionName]}
                </label>;
              })}
            </div>
          </fieldset>)}
          <fieldset className="rounded-lg border border-stone-200 p-3">
            <legend className="px-1 text-sm font-medium">{text.roles}</legend>
            <label className="flex items-center gap-2 text-sm">
              {ownRole && role?.roles_assign && <input type="hidden" name="permissions" value="roles_assign" />}
              <input type="checkbox" name="permissions" value="roles_assign" defaultChecked={role?.roles_assign ?? false} disabled={ownRole} />
              {text.permissionAssignRoles}
            </label>
            <p className="mt-2 text-sm text-stone-600">{text.permissionAssignRolesHint}</p>
            <label className="mt-3 flex items-center gap-2 text-sm">
              {ownRole && role?.roles_manage && <input type="hidden" name="permissions" value="roles_manage" />}
              <input type="checkbox" name="permissions" value="roles_manage" defaultChecked={role?.roles_manage ?? false} disabled={ownRole} />
              {text.permissionManageRoles}
            </label>
            <p className="mt-2 text-sm text-stone-600">{text.permissionManageRolesHint}</p>
          </fieldset>
          <fieldset className="rounded-lg border border-stone-200 p-3">
            <legend className="px-1 text-sm font-medium">{text.members}</legend>
            <label className="flex items-center gap-2 text-sm">
              {ownRole && role?.members_manage && <input type="hidden" name="permissions" value="members_manage" />}
              <input type="checkbox" name="permissions" value="members_manage" defaultChecked={role?.members_manage ?? false} disabled={ownRole} />
              {text.permissionManageMembers}
            </label>
            <p className="mt-2 text-sm text-stone-600">{text.permissionManageMembersHint}</p>
          </fieldset>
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

function RoleRow({ tenantId, languages, role, ownRole }: { tenantId: string; languages: Locale[]; role: CustomRole; ownRole: boolean }) {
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
    {editing && <RoleForm tenantId={tenantId} languages={languages} role={role} ownRole={ownRole} onCancel={() => setEditing(false)} />}
    <Feedback state={state} />
  </li>;
}

export function CustomRoles({ tenantId, languages, roles, ownRoleId = null }: { tenantId: string; languages: Locale[]; roles: CustomRole[]; ownRoleId?: string | null }) {
  const text = translations[useLocale()];
  const [adding, setAdding] = useState(false);
  return <div className="mt-4 max-w-3xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
    <p className="text-sm text-stone-600">{text.rolesDescription}</p>
    <OwnerRole />
    <button type="button" className={`${buttonClass} mt-4`} onClick={() => setAdding(!adding)}>{adding ? text.cancel : text.roleAdd}</button>
    {adding && <RoleForm tenantId={tenantId} languages={languages} onCancel={() => setAdding(false)} />}
    {roles.length ? <ul className="mt-4 space-y-2">{roles.map((role) => <RoleRow key={role.id} tenantId={tenantId} languages={languages} role={role} ownRole={role.id === ownRoleId} />)}</ul>
      : <p className="mt-4 text-sm text-stone-600">{text.rolesEmpty}</p>}
  </div>;
}
