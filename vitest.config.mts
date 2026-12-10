import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const integrationTests = "**/*.integration.{test,spec}.?(c|m)[jt]s?(x)";
const databaseTests = "**/*.database.{test,spec}.?(c|m)[jt]s?(x)";
const futureTests = ["**/*.api.{test,spec}.?(c|m)[jt]s?(x)", "**/*.e2e.{test,spec}.?(c|m)[jt]s?(x)"];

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
          exclude: ["**/node_modules/**", "**/.next/**", integrationTests, databaseTests, ...futureTests],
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
    ],
  },
});
