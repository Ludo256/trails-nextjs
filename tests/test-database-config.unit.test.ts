import { describe, expect, test } from "vitest";
import { resolveTestDatabaseUrl } from "./test-database-config.mjs";

describe("test database configuration", () => {
  test("uses DATABASE_URL from the test-specific file", () => {
    expect(resolveTestDatabaseUrl('DATABASE_URL="postgres://test/database"\n', undefined))
      .toBe("postgres://test/database");
  });

  test("allows an explicit test database override", () => {
    expect(resolveTestDatabaseUrl("DATABASE_URL=postgres://test/database", "postgres://ci/database"))
      .toBe("postgres://ci/database");
  });

  test("does not use an inherited DATABASE_URL when no test database is configured", () => {
    expect(resolveTestDatabaseUrl(undefined, undefined)).toBeUndefined();
    expect(resolveTestDatabaseUrl("OTHER=value", undefined)).toBeUndefined();
  });
});
