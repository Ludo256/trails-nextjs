"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import { changeDisplay, displayFields, type DisplayActionState } from "@/src/services/displays/displays";

export async function updateDisplay(_previous: DisplayActionState, formData: FormData): Promise<DisplayActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const tenantId = formData.get("tenantId");
  const id = formData.get("id");
  if (typeof tenantId !== "string" || typeof id !== "string") return { status: "invalid" };
  try {
    let result: DisplayActionState;
    if (kind === "delete") {
      result = await changeDisplay(session.user.id, { kind, tenantId, id });
    } else if (kind === "save") {
      const en = formData.get("en");
      const fr = formData.get("fr");
      const trailIds = formData.getAll("trailIds");
      if (typeof en !== "string" || typeof fr !== "string" || trailIds.some((trailId) => typeof trailId !== "string")) return { status: "invalid" };
      const flags = Object.fromEntries(displayFields.map((field) => [field, formData.get(field) === "yes"])) as Record<(typeof displayFields)[number], boolean>;
      result = await changeDisplay(session.user.id, {
        kind, tenantId, id: id || null, en, fr, trailIds: trailIds as string[], isPublic: formData.get("isPublic") === "yes", ...flags,
      });
    } else return { status: "invalid" };
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Display update failed:", error);
    return { status: "error" };
  }
}
