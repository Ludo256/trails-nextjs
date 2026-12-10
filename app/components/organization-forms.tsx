"use client";

import { useActionState, useId, useState } from "react";
import { updateOrganization } from "../actions/organizations";
import { useLocale } from "./locale-provider";
import { Modal } from "./modal";
import { Select } from "./select";
import { useToast } from "./toast";
import { translations, type Locale } from "@/src/lib/translations";
import type { CustomRole, OrganizationActionState, PendingInvitation } from "@/src/services/organizations";
import { canGrantPermissions, type Permissions } from "@/src/lib/role-permissions";
import { LocalTimestamp } from "./local-timestamp";

const initialState: OrganizationActionState = { status: "idle" };
const inputClass = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass = "rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-60";

function feedbackMessages(text: (typeof translations)[Locale]) {
  return {
    idle: "",
    success: text.organizationSaved,
    invalid: text.organizationInvalid,
    forbidden: text.organizationForbidden,
    alreadyMember: text.invitationAlreadyMember,
    invalidInvitation: text.invitationInvalid,
    error: text.organizationError,
  };
}

function Feedback({ state }: { state: OrganizationActionState }) {
  const text = translations[useLocale()];
  if (state.status === "idle") return null;
  return <p role={state.status === "success" ? "status" : "alert"} className={`mt-2 text-sm ${state.status === "success" ? "text-emerald-800" : "text-red-800"}`}>{feedbackMessages(text)[state.status]}</p>;
}

export function InviteMemberForm({ tenantId, roles, canAssignRoles, permissions }: { tenantId: string; roles: CustomRole[]; canAssignRoles: boolean; permissions: Permissions }) {
  const locale = useLocale();
  const text = translations[locale];
  const [open, setOpen] = useState(false);
  const [emails, setEmails] = useState("");
  const [state, action, pending] = useActionState(async (previous: OrganizationActionState, data: FormData) => {
    const result = await updateOrganization(previous, data);
    if (result.status === "success") setEmails("");
    return result;
  }, initialState);
  return (
    <div className="mt-5 border-t border-stone-200 pt-5">
      <button type="button" className={buttonClass} onClick={() => setOpen(true)}>{text.addMember}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={text.inviteMember} description={text.invitationHint} closeLabel={text.close} closeDisabled={pending}>
        <form action={action}>
          <input type="hidden" name="kind" value="invite" />
          <input type="hidden" name="tenantId" value={tenantId} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex w-full flex-col gap-1 text-sm font-medium">{text.invitationEmails}
              <span className="font-normal text-stone-600">{text.invitationEmailsHint}</span>
              <textarea className={inputClass} name="email" rows={3} value={emails}
                onChange={(event) => setEmails(event.target.value)} required />
            </label>
            {canAssignRoles ? <label className="flex flex-col gap-1 text-sm font-medium">{text.role}
              <Select name="roleId" defaultValue="" options={[
                { value: "", label: text.noRole },
                ...roles.filter((role) => canGrantPermissions(permissions, role)).map((role) => ({ value: role.id, label: role[locale] || role[locale === "en" ? "fr" : "en"] || "—" })),
              ]} />
            </label> : <input type="hidden" name="roleId" value="" />}
            <button className={buttonClass} disabled={pending}>{pending ? text.saving : text.inviteMember}</button>
          </div>
          {state.emailError ? <p role="alert" className="mt-2 text-sm text-red-800">{text.invitationEmailsInvalid}</p> : <Feedback state={state} />}
          {state.invitationLinks && (
            <div className="mt-3">
              <p role="status" className="mb-2 text-sm text-emerald-800">{text.invitationNotSent}</p>
              <p className="text-sm">{text.invitationBatchCreated}</p>
              <ul className="mt-3 space-y-3">
                {state.invitationLinks.map((link) => <li key={link.url}><CreatedInvitationLink email={link.email} url={link.url} /></li>)}
              </ul>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

function CreatedInvitationLink({ email, url }: { email: string; url: string }) {
  const text = translations[useLocale()];
  const [copyStatus, setCopyStatus] = useState<"idle" | "success" | "error">("idle");
  return <div>
    <label className="block text-sm font-medium">{email}
      <input readOnly value={url} onFocus={(event) => event.currentTarget.select()} className={`${inputClass} mt-2 w-full`} />
    </label>
    <button type="button" aria-label={`${text.copyInvitation}: ${email}`} className={`${buttonClass} mt-2`} onClick={async () => {
      try {
        await navigator.clipboard.writeText(url);
        setCopyStatus("success");
      } catch {
        setCopyStatus("error");
      }
    }}>{text.copyInvitation}</button>
    {copyStatus !== "idle" && <p role={copyStatus === "success" ? "status" : "alert"} className="mt-2 text-sm">{copyStatus === "success" ? text.invitationCopied : text.invitationCopyError}</p>}
  </div>;
}

export function PendingInvitations({ tenantId, invitations }: { tenantId: string; invitations: PendingInvitation[] }) {
  const text = translations[useLocale()];
  const [revokedEmail, setRevokedEmail] = useState("");
  return <section className="mt-6 border-t border-stone-200 pt-5">
    <h4 className="text-lg font-semibold">{text.pendingInvitations}</h4>
    {revokedEmail && <p role="status" className="mt-2 text-sm text-emerald-800">{text.invitationRevoked} {revokedEmail}</p>}
    {!invitations.length ? <p className="mt-2 text-sm text-stone-600">{text.noPendingInvitations}</p> :
      <ul className="mt-3 divide-y divide-stone-200">
        {invitations.map((invitation) => <PendingInvitationRow key={invitation.id} tenantId={tenantId} invitation={invitation} onRevoked={setRevokedEmail} />)}
      </ul>}
  </section>;
}

function PendingInvitationRow({ tenantId, invitation, onRevoked }: { tenantId: string; invitation: PendingInvitation; onRevoked: (email: string) => void }) {
  const text = translations[useLocale()];
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  return <li>
    <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}
      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
      <span className="min-w-0 break-words font-medium">{invitation.email} · {invitation.expired ? text.invitationExpired : text.invitationPending}</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`h-4 w-4 shrink-0 text-stone-600 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}>
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <div id={detailsId} aria-hidden={!open} inert={!open}
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-in-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
      <div className="min-h-0 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3">
          <div className="text-sm">
            <p>{text.invitationDate}: {invitation.createdAt ? <LocalTimestamp value={invitation.createdAt} /> : text.invitationDateUnknown}</p>
            <p>{text.invitationLastSent}: {text.invitationNeverSent}</p>
            <p>{text.invitationExpires}: <LocalTimestamp value={invitation.expiresAt} /></p>
            <p className="text-stone-600">{text.invitationNotSent}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!invitation.expired && (invitation.copyable
              ? <CopyInvitationForm tenantId={tenantId} invitationId={invitation.id} email={invitation.email} />
              : <p className="max-w-xs text-sm text-stone-600">{text.invitationLinkUnavailable}</p>)}
            <RevokeInvitationForm tenantId={tenantId} invitationId={invitation.id} email={invitation.email} onRevoked={onRevoked} />
          </div>
        </div>
      </div>
    </div>
  </li>;
}

function CopyInvitationForm({ tenantId, invitationId, email }: { tenantId: string; invitationId: string; email: string }) {
  const text = translations[useLocale()];
  const [copyStatus, setCopyStatus] = useState<"idle" | "success" | "error">("idle");
  const [state, action, pending] = useActionState(async (previous: OrganizationActionState, data: FormData) => {
    const result = await updateOrganization(previous, data);
    if (result.status === "success" && result.invitationUrl) {
      try {
        await navigator.clipboard.writeText(result.invitationUrl);
        setCopyStatus("success");
      } catch {
        setCopyStatus("error");
      }
    } else {
      setCopyStatus("idle");
    }
    return result;
  }, initialState);
  return <form action={action}>
    <input type="hidden" name="kind" value="copyInvitation" />
    <input type="hidden" name="tenantId" value={tenantId} />
    <input type="hidden" name="invitationId" value={invitationId} />
    <button aria-label={`${text.copyInvitation}: ${email}`} className={buttonClass} disabled={pending}>{pending ? text.saving : text.copyInvitation}</button>
    {state.status !== "success" && <Feedback state={state} />}
    {copyStatus === "success" && <p role="status" className="mt-2 text-sm">{text.invitationCopied}</p>}
    {copyStatus === "error" && state.invitationUrl && <label className="mt-2 block text-sm" role="alert">{text.invitationCopyError}
      <input className={`${inputClass} mt-2 w-full`} readOnly value={state.invitationUrl} onFocus={(event) => event.currentTarget.select()} />
    </label>}
  </form>;
}

function RevokeInvitationForm({ tenantId, invitationId, email, onRevoked }: { tenantId: string; invitationId: string; email: string; onRevoked: (email: string) => void }) {
  const text = translations[useLocale()];
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (previous: OrganizationActionState, data: FormData) => {
    const result = await updateOrganization(previous, data);
    if (result.status === "success") {
      setOpen(false);
      onRevoked(email);
    }
    return result;
  }, initialState);
  return <div>
    <button type="button" aria-label={`${text.revokeInvitation}: ${email}`} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" onClick={() => setOpen(true)} disabled={pending || state.status === "success"}>{text.revokeInvitation}</button>
    <Modal open={open} onClose={() => setOpen(false)} title={text.revokeInvitation} description={text.confirmRevokeInvitation} closeLabel={text.close} closeDisabled={pending}>
      <p className="break-words font-medium">{email}</p>
      <form action={action} className="mt-4">
        <input type="hidden" name="kind" value="revokeInvitation" />
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="invitationId" value={invitationId} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium disabled:opacity-60" onClick={() => setOpen(false)} disabled={pending}>{text.cancel}</button>
          <button type="submit" className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" disabled={pending}>{pending ? text.saving : text.revokeInvitation}</button>
        </div>
        {state.status !== "success" && <Feedback state={state} />}
      </form>
    </Modal>
  </div>;
}

export function RemoveMemberForm({ tenantId, userId, name }: { tenantId: string; userId: string; name: string }) {
  const text = translations[useLocale()];
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (previous: OrganizationActionState, data: FormData) => {
    const result = await updateOrganization(previous, data);
    if (result.status === "success") setOpen(false);
    return result;
  }, initialState);
  return (
    <div>
      <button type="button" aria-label={`${text.removeMember}: ${name}`} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" onClick={() => setOpen(true)} disabled={pending}>{text.removeMember}</button>
      {state.status === "success" && <Feedback state={state} />}
      <Modal open={open} onClose={() => setOpen(false)} title={text.removeMember} description={text.confirmRemoveMember} closeLabel={text.close} closeDisabled={pending}>
        <p className="font-medium">{name}</p>
        <form action={action} className="mt-4">
          <input type="hidden" name="kind" value="remove" />
          <input type="hidden" name="tenantId" value={tenantId} />
          <input type="hidden" name="userId" value={userId} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium disabled:opacity-60" onClick={() => setOpen(false)} disabled={pending}>{text.cancel}</button>
            <button type="submit" className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-800 hover:bg-red-50 disabled:opacity-60" disabled={pending}>{pending ? text.saving : text.removeMember}</button>
          </div>
          {state.status !== "success" && <Feedback state={state} />}
        </form>
      </Modal>
    </div>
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
  const showToast = useToast();
  const [, action, pending] = useActionState(async (previous: OrganizationActionState, data: FormData) => {
    const result = await updateOrganization(previous, data);
    if (result.status !== "idle") {
      showToast({
        type: result.status === "success" ? "success" : "error",
        message: feedbackMessages(text)[result.status],
      });
    }
    return result;
  }, initialState);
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
