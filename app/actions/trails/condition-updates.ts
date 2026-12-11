"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import {
  createTrailConditionUpdate as saveTrailConditionUpdate,
  type ConditionTagOperation,
  type TrailConditionUpdateActionState,
} from "@/src/services/trails/trail-condition-updates";

export async function createTrailConditionUpdate(
  _previous: TrailConditionUpdateActionState,
  formData: FormData,
): Promise<TrailConditionUpdateActionState> {
  const session = await requireSession();
  const tenantId = formData.get("tenantId");
  const trailIds = formData.getAll("trailIds");
  const statusId = formData.get("statusId");
  const operation = formData.get("conditionOperation");
  const conditionIds = formData.getAll("conditionIds");
  if (
    typeof tenantId !== "string" ||
    typeof statusId !== "string" ||
    (operation !== "keep" && operation !== "add" && operation !== "remove" && operation !== "replace") ||
    !trailIds.every((id): id is string => typeof id === "string") ||
    !conditionIds.every((id): id is string => typeof id === "string")
  ) {
    return { status: "invalid" };
  }

  try {
    const result = await saveTrailConditionUpdate(
      session.user.id,
      tenantId.toLowerCase(),
      trailIds.map((id) => id.toLowerCase()),
      statusId ? statusId.toLowerCase() : null,
      operation satisfies ConditionTagOperation,
      conditionIds.map((id) => id.toLowerCase()),
    );
    if (result.status === "success") {
      revalidatePath("/dashboard");
      for (const trailId of trailIds) revalidatePath(`/trails/${trailId}`);
    }
    return result;
  } catch (error) {
    console.error("Trail condition update creation failed:", error);
    return { status: "error" };
  }
}
