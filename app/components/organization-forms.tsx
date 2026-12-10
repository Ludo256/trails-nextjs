"use client";

import { useActionState, useState } from "react";
import { updateOrganization } from "../actions/organizations";
import { useLocale } from "./locale-provider";
import { Modal } from "./modal";
import { Select } from "./select";
import { translations, type Locale } from "@/src/lib/translations";
import type { CustomRole, OrganizationActionState } from "@/src/services/organizations";
import { canGrantPermissions, type Permissions } from "@/src/lib/role-permissions";

const initialState: OrganizationActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

function Feedback({ state }: { state: OrganizationActionState }) {
  const text = translations[useLocale()];
  const messages = {
    idle: "",
    success: text.organizationSaved,
    invalid: text.organizationInvalid,
    forbidden: text.organizationForbidden,
    invalidInvitation: text.invitationInvalid,
    error: text.organizationError,
  };
  if (state.status === "idle") return null;
  return <p role={state.status === "success" ? "status" : "alert"} className={`mt-2 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>{messages[state.status]}</p>;
}

export function InviteMemberForm({ tenantId, roles, canAssignRoles, permissions }: { tenantId: string; roles: CustomRole[]; canAssignRoles: boolean; permissions: Permissions }) {
  const locale = useLocale();
  const text = translations[locale];
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(updateOrganization, initialState);
  return (
    <div className="mt-5 border-t border-stone-200 pt-5">
      <button type="button" className={buttonClass} onClick={() => setOpen(true)}>{text.addMember}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={text.inviteMember} description={text.invitationHint} closeLabel={text.close} closeDisabled={pending}>
        <form action={action}>
          <input type="hidden" name="kind" value="invite" />
          <input type="hidden" name="tenantId" value={tenantId} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">{text.email}
              <input className={inputClass} name="email" type="email" maxLength={254} required />
            </label>
            {canAssignRoles ? <label className="flex flex-col gap-1 text-sm font-medium">{text.role}
              <Select name="roleId" defaultValue="" options={[
                { value: "", label: text.noRole },
                ...roles.filter((role) => canGrantPermissions(permissions, role)).map((role) => ({ value: role.id, label: role[locale] || role[locale === "en" ? "fr" : "en"] || "—" })),
              ]} />
            </label> : <input type="hidden" name="roleId" value="" />}
            <button className={buttonClass} disabled={pending}>{pending ? text.saving : text.inviteMember}</button>
          </div>
          <Feedback state={state} />
          {state.invitationUrl && (
            <div className="mt-3">
              <label className="block text-sm font-medium">{text.invitationCreated}
                <input readOnly value={state.invitationUrl} onFocus={(event) => event.currentTarget.select()} className={`${inputClass} mt-2 w-full`} />
              </label>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

export function RemoveMemberForm({ tenantId, userId, name }: { tenantId: string; userId: string; name: string }) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateOrganization, initialState);
  return (
    <form action={action} onSubmit={(event) => { if (!window.confirm(text.confirmRemoveMember)) event.preventDefault(); }}>
      <input type="hidden" name="kind" value="remove" />
      <input type="hidden" name="tenantId" value={tenantId} />
      <input type="hidden" name="userId" value={userId} />
      <button aria-label={`${text.removeMember}: ${name}`} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" disabled={pending}>{pending ? text.saving : text.removeMember}</button>
      <Feedback state={state} />
    </form>
  );
}

export function EditMemberRoleForm({
  tenantId,
  userId,
  name,
  roleId,
  roles,
  permissions,
  ownerRoleId,
}: {
  tenantId: string;
  userId: string;
  name: string;
  roleId: string | null;
  roles: CustomRole[];
  permissions: Permissions;
  ownerRoleId?: string;
}) {
  const locale = useLocale();
  const text = translations[locale];
  const [state, action, pending] = useActionState(updateOrganization, initialState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="kind" value="role" />
      <input type="hidden" name="tenantId" value={tenantId} />
      <input type="hidden" name="userId" value={userId} />
      <label className="flex flex-col gap-1 text-sm font-medium">{text.role}
        <Select aria-label={`${text.role}: ${name}`} name="roleId" defaultValue={roleId ?? ""} options={[
          { value: "", label: text.noRole },
          ...(ownerRoleId ? [{ value: ownerRoleId, label: text.owner }] : []),
          ...roles.filter((role) => role.id === roleId || canGrantPermissions(permissions, role)).map((role) => ({ value: role.id, label: role[locale] || role[locale === "en" ? "fr" : "en"] || "—" })),
        ]} />
      </label>
      <button className={buttonClass} disabled={pending}>{pending ? text.saving : text.saveRole}</button>
      <Feedback state={state} />
    </form>
  );
}

export function LanguagesForm({ tenantId, languages }: { tenantId: string; languages: Locale[] }) {
  const text = translations[useLocale()];
  const [state, action, pending] = useActionState(updateOrganization, initialState);
  return (
    <form action={action} className="mt-4">
      <input type="hidden" name="kind" value="languages" />
      <input type="hidden" name="tenantId" value={tenantId} />
      <fieldset className="flex flex-wrap gap-5">
        <legend className="sr-only">{text.requiredLanguages}</legend>
        {(["en", "fr"] as const).map((language) => (
          <label key={language} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="languages" value={language} defaultChecked={languages.includes(language)} />
            {language === "en" ? text.english : text.french}
          </label>
        ))}
      </fieldset>
      <button className={`${buttonClass} mt-4`} disabled={pending}>{pending ? text.saving : text.saveLanguages}</button>
      <Feedback state={state} />
    </form>
  );
}
