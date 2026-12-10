import { parseEnv } from "node:util";

export function resolveTestDatabaseUrl(testEnv: string | undefined, override: string | undefined) {
  if (override !== undefined) return override;
  return testEnv === undefined ? undefined : parseEnv(testEnv).DATABASE_URL;
}
