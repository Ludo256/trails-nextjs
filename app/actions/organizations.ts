"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import {
  acceptInvitation,
  changeOrganization,
  createOrganization,
  declineInvitation,
  inspectInvitation,
  type InvitationDetails,
  type CreateOrganizationState,
  type OrganizationActionState,
} from "@/src/services/organizations";
import {
  changeReportOption,
  type ReportOptionActionState,
} from "@/src/services/trail-reports/report-options";
import { isLocale } from "@/src/lib/translations";
import { changeCustomRole, type RoleActionState } from "@/src/services/roles";
import { isPermission, permissionKeys, type Permissions } from "@/src/lib/role-permissions";

export async function updateOrganization(
  _previous: OrganizationActionState,
  formData: FormData,
): Promise<OrganizationActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const tenantId = formData.get("tenantId");
  if (typeof tenantId !== "string") return { status: "invalid" };

  try {
    let result: OrganizationActionState;
    if (kind === "invite") {
      const email = formData.get("email");
      const roleId = formData.get("roleId");
      if (typeof email !== "string" || typeof roleId !== "string") return { status: "invalid" };
      result = await changeOrganization(session.user.id, { kind, tenantId, email: email.trim(), roleId: roleId || null });
    } else if (kind === "revokeInvitation" || kind === "copyInvitation") {
      const invitationId = formData.get("invitationId");
      if (typeof invitationId !== "string") return { status: "invalid" };
      result = await changeOrganization(session.user.id, { kind, tenantId, invitationId });
    } else if (kind === "role") {
      const userId = formData.get("userId");
      const roleId = formData.get("roleId");
      if (typeof userId !== "string" || typeof roleId !== "string") return { status: "invalid" };
      result = await changeOrganization(session.user.id, { kind, tenantId, userId, roleId: roleId || null });
    } else if (kind === "remove") {
      const userId = formData.get("userId");
      if (typeof userId !== "string") return { status: "invalid" };
      result = await changeOrganization(session.user.id, { kind, tenantId, userId });
    } else if (kind === "languages") {
      const languages = formData.getAll("languages");
      if (!languages.every((language): language is string => typeof language === "string" && isLocale(language))) {
        return { status: "invalid" };
      }

      result = await changeOrganization(session.user.id, { kind, tenantId, languages: languages.filter(isLocale) });
    } else {
      return { status: "invalid" };
    }

    if (result.status === "success" && kind !== "copyInvitation") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Organization update failed:", error);
    return { status: "error" };
  }
}

export async function invitationDetails(value: string): Promise<InvitationDetails> {
  try {
    return await inspectInvitation(value);
  } catch (error) {
    console.error("Invitation lookup failed:", error);
    return { status: "error" };
  }
}

export async function declineOnboardingInvitation(
  _previous: OrganizationActionState,
  formData: FormData,
): Promise<OrganizationActionState> {
  const session = await requireSession();
  const value = formData.get("invitation");
  if (typeof value !== "string") return { status: "invalid" };
  try {
    const result = await declineInvitation(session.user.id, value);
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Invitation decline failed:", error);
    return { status: "error" };
  }
}

export async function updateCustomRole(_previous: RoleActionState, formData: FormData): Promise<RoleActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const tenantId = formData.get("tenantId");
  const id = formData.get("id");
  if (typeof tenantId !== "string" || (id !== null && typeof id !== "string")) return { status: "invalid" };
  try {
    let result: RoleActionState;
    if (kind === "roleSave") {
      const en = formData.get("en");
      const fr = formData.get("fr");
      const chosen = formData.getAll("permissions");
      if (typeof en !== "string" || typeof fr !== "string" ||
          !chosen.every((item): item is string => typeof item === "string" && isPermission(item))) return { status: "invalid" };
      const permissions = Object.fromEntries(permissionKeys.map((key) => [key, chosen.includes(key)])) as Permissions;
      result = await changeCustomRole(session.user.id, { kind: "save", tenantId, id, en, fr, permissions });
    } else if (kind === "roleDelete" && typeof id === "string") {
      result = await changeCustomRole(session.user.id, { kind: "delete", tenantId, id });
    } else return { status: "invalid" };
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Role update failed:", error);
    return { status: "error" };
  }
}

export async function updateReportOption(
  _previous: ReportOptionActionState,
  formData: FormData,
): Promise<ReportOptionActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const tenantId = formData.get("tenantId");
  const type = formData.get("optionType");
  const id = formData.get("id");
  if (typeof tenantId !== "string" ||
      (type !== "status" && type !== "condition") ||
      (id !== null && typeof id !== "string")) {
    return { status: "invalid" };
  }

  let result: ReportOptionActionState;
  try {
    if (kind === "reportOptionSave") {
      const en = formData.get("en");
      const fr = formData.get("fr");
      if (typeof en !== "string" || typeof fr !== "string") return { status: "invalid" };
      result = await changeReportOption(session.user.id, {
        operation: "save",
        tenantId,
        type,
        id,
        en,
        fr,
      });
    } else if (kind === "reportOptionDelete" && typeof id === "string") {
      result = await changeReportOption(session.user.id, {
        operation: "delete",
        tenantId,
        type,
        id,
      });
    } else {
      return { status: "invalid" };
    }

    if (result.status === "success") {
      revalidatePath("/dashboard");
      return { status: "success" };
    }
    return result;
  } catch (error) {
    console.error("Report option update failed:", error);
    return { status: "error" };
  }
}

export async function createOnboardingOrganization(
  _previous: CreateOrganizationState,
  formData: FormData,
): Promise<CreateOrganizationState> {
  const session = await requireSession();
  const name = formData.get("name");
  if (typeof name !== "string") return { status: "invalid" };
  const languages = formData.getAll("languages");
  if (!languages.every((language): language is string => typeof language === "string")) {
    return { status: "invalidLanguages" };
  }
  try {
    const result = await createOrganization(session.user.id, name, languages);
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Organization onboarding failed:", error);
    return { status: "error" };
  }
}

export async function completeOnboarding(
  _previous: OrganizationActionState,
  formData: FormData,
): Promise<OrganizationActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const value = formData.get("invitation");
  if (kind !== "accept" || typeof value !== "string") return { status: "invalid" };
  try {
    const result = await acceptInvitation(session.user.id, value);
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Organization onboarding failed:", error);
    return { status: "error" };
  }
}
