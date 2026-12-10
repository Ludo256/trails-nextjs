"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/src/lib/auth-guard";
import { isLocale } from "@/src/lib/translations";
import { updateDisplayLanguage as saveDisplayLanguage } from "@/src/services/preferences";

export async function updateDisplayLanguage(language: string) {
  if (!isLocale(language)) {
    throw new Error("Unsupported display language.");
  }

  const session = await requireSession();
  await saveDisplayLanguage(session.user.id, language);

  revalidatePath("/", "layout");
}
