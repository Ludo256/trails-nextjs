import "server-only";
import { cache } from "react";
import { getDisplayLanguage } from "@/src/services/preferences";
import { getSession } from "./auth-guard";
import type { Locale } from "./translations";

export const getCurrentDisplayLanguage = cache(async (): Promise<Locale> => {
  const session = await getSession();
  if (!session) return "en";

  return getDisplayLanguage(session.user.id);
});
