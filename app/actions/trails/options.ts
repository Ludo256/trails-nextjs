"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import { changeTrailOption, type TrailOptionActionState } from "@/src/services/trails/trail-options";

export async function updateTrailOption(
  _previous: TrailOptionActionState,
  formData: FormData,
): Promise<TrailOptionActionState> {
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

  let result: TrailOptionActionState;
  try {
    if (kind === "reportOptionSave") {
      const en = formData.get("en");
      const fr = formData.get("fr");
      if (typeof en !== "string" || typeof fr !== "string") return { status: "invalid" };
      result = await changeTrailOption(session.user.id, { operation: "save", tenantId, type, id, en, fr });
    } else if (kind === "reportOptionDelete" && typeof id === "string") {
      result = await changeTrailOption(session.user.id, { operation: "delete", tenantId, type, id });
    } else {
      return { status: "invalid" };
    }

    if (result.status === "success") {
      revalidatePath("/dashboard");
      return { status: "success" };
    }
    return result;
  } catch (error) {
    console.error("Trail option update failed:", error);
    return { status: "error" };
  }
}
