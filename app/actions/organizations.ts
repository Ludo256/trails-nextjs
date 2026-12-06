"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import { acceptInvitation, changeOrganization, createOrganization, type OrganizationActionState } from "@/src/lib/organizations";
import { isLocale } from "@/src/lib/translations";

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
      const role = formData.get("role");
      if (typeof email !== "string" || (role !== "admin" && role !== "staff")) return { status: "invalid" };
      result = await changeOrganization(session.user.id, { kind, tenantId, email: email.trim(), role });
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

    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Organization update failed:", error);
    return { status: "error" };
  }
}

export async function completeOnboarding(
  _previous: OrganizationActionState,
  formData: FormData,
): Promise<OrganizationActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const value = formData.get(kind === "create" ? "name" : "invitation");
  if ((kind !== "create" && kind !== "accept") || typeof value !== "string") return { status: "invalid" };
  try {
    const result = kind === "create"
      ? await createOrganization(session.user.id, value)
      : await acceptInvitation(session.user.id, value);
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Organization onboarding failed:", error);
    return { status: "error" };
  }
}
