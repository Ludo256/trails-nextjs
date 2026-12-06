"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { userPreferences } from "@/src/db/schema/preferences";
import { requireSession } from "@/src/lib/auth-guard";
import { isLocale } from "@/src/lib/translations";

export async function updateDisplayLanguage(language: string) {
  if (!isLocale(language)) {
    throw new Error("Unsupported display language.");
  }

  const session = await requireSession();
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${session.user.id}, true)`);
    await tx
      .insert(userPreferences)
      .values({ userId: session.user.id, displayLanguage: language })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { displayLanguage: language, updatedAt: new Date() },
      });
  });

  revalidatePath("/", "layout");
}
