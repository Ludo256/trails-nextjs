import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { userPreferences } from "@/src/db/schema/preferences";
import { isLocale, type Locale } from "@/src/lib/translations";

export async function getDisplayLanguage(userId: string): Promise<Locale> {
  const [preference] = await getDb()
    .select({ displayLanguage: userPreferences.displayLanguage })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  return preference?.displayLanguage ?? "en";
}

export async function updateDisplayLanguage(userId: string, language: string): Promise<void> {
  if (!isLocale(language)) {
    throw new Error("Unsupported display language.");
  }

  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    await tx
      .insert(userPreferences)
      .values({ userId, displayLanguage: language })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { displayLanguage: language, updatedAt: new Date() },
      });
  });
}
