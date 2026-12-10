"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import { changeTrail, type TrailActionState } from "@/src/services/trails/trails";

export async function updateTrail(_previous: TrailActionState, formData: FormData): Promise<TrailActionState> {
  const session = await requireSession();
  const kind = formData.get("kind");
  const tenantId = formData.get("tenantId");
  const id = formData.get("id");
  if (typeof tenantId !== "string" || typeof id !== "string") return { status: "invalid" };
  try {
    let result: TrailActionState;
    if (kind === "archive") {
      result = await changeTrail(session.user.id, { kind, tenantId, id });
    } else if (kind === "save") {
      const parentId = formData.get("parentId");
      const en = formData.get("en");
      const fr = formData.get("fr");
      const difficulty = formData.get("difficulty");
      const dogs = formData.get("dogsAllowed");
      const bikes = formData.get("bikesAllowed");
      const visibility = formData.get("isPublic");
      if (typeof parentId !== "string" || typeof en !== "string" || typeof fr !== "string" ||
          typeof difficulty !== "string" || (dogs !== "yes" && dogs !== "no") ||
          (bikes !== "yes" && bikes !== "no") || (visibility !== "yes" && visibility !== "no")) return { status: "invalid" };
      result = await changeTrail(session.user.id, {
        kind, tenantId, id: id || null, parentId: parentId || null, en, fr, difficulty,
        dogsAllowed: dogs === "yes", bikesAllowed: bikes === "yes", isPublic: visibility === "yes",
      });
    } else return { status: "invalid" };
    if (result.status === "success") revalidatePath("/dashboard");
    return result;
  } catch (error) {
    console.error("Trail update failed:", error);
    return { status: "error" };
  }
}
