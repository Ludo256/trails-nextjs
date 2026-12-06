import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { getDb } from "../db";
import { userPreferences } from "../db/schema/preferences";
import { getSession } from "./auth-guard";
import type { Locale } from "./translations";

export const getCurrentDisplayLanguage = cache(async (): Promise<Locale> => {
  const session = await getSession();
  if (!session) return "en";

  const [preference] = await getDb()
    .select({ displayLanguage: userPreferences.displayLanguage })
    .from(userPreferences)
    .where(eq(userPreferences.userId, session.user.id))
    .limit(1);

  return preference?.displayLanguage ?? "en";
});
