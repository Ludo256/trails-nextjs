import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { resolveTestDatabaseUrl } from "./tests/test-database-config.mjs";

const testEnvFile = fileURLToPath(new URL("./.env.test", import.meta.url));
const testEnv = existsSync(testEnvFile) ? readFileSync(testEnvFile, "utf8") : undefined;
const testDatabaseUrl = resolveTestDatabaseUrl(testEnv, process.env.TEST_DATABASE_URL);
if (testDatabaseUrl !== undefined) process.env.TEST_DATABASE_URL = testDatabaseUrl;

const integrationTests = "**/*.integration.{test,spec}.?(c|m)[jt]s?(x)";
const databaseTests = "**/*.database.{test,spec}.?(c|m)[jt]s?(x)";
const apiTests = "**/*.api.{test,spec}.?(c|m)[jt]s?(x)";
const e2eTests = "**/*.e2e.{test,spec}.?(c|m)[jt]s?(x)";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": fileURLToPath(new URL("./tests/server-only.ts", import.meta.url)) },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: ["**/*.{test,spec}.?(c|m)[jt]s?(x)"],
          exclude: ["**/node_modules/**", "**/.next/**", integrationTests, databaseTests, apiTests, e2eTests],
          setupFiles: ["./tests/vitest.setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "database",
          environment: "node",
          include: [databaseTests],
          exclude: ["**/node_modules/**", "**/.next/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: [integrationTests],
          exclude: ["**/node_modules/**", "**/.next/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "api",
          environment: "node",
          include: [apiTests],
          exclude: ["**/node_modules/**", "**/.next/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "e2e",
          environment: "node",
          include: [e2eTests],
          exclude: ["**/node_modules/**", "**/.next/**"],
        },
      },
    ],
  },
});
