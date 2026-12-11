import nextEnv from "@next/env";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const safePath = "/usr/bin:/bin:/usr/sbin:/sbin";

nextEnv.loadEnvConfig(process.cwd(), true);

if (process.env.NODE_ENV !== "development") {
  throw new Error("NODE_ENV must be development to reset the database.");
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set to a disposable development database.");
}

const confirmation = process.argv[2]?.match(/^--confirm=(.+)$/)?.[1];
if (!confirmation || process.argv.length !== 3) {
  throw new Error("Pass --confirm=<database name> to reset the database.");
}
if (["postgres", "template0", "template1"].includes(confirmation)) {
  throw new Error("Cannot reset a PostgreSQL maintenance or template database.");
}

const baseline = await readFile("src/db/baseline.sql", "utf8");
const client = postgres(databaseUrl, { max: 1 });
try {
  const [database] = await client`SELECT current_database() AS name`;
  if (database.name !== confirmation) {
    throw new Error("--confirm does not match the connected database name.");
  }

  await client.begin(async (transaction) => {
    const schemas = await transaction`
      SELECT nspname FROM pg_namespace
      WHERE nspname <> 'information_schema' AND nspname NOT LIKE 'pg\\_%'
    `;
    for (const { nspname } of schemas) {
      await transaction`DROP SCHEMA ${transaction(nspname)} CASCADE`;
    }
    await transaction`CREATE SCHEMA public`;
    await transaction.unsafe(baseline).simple();
  });
} finally {
  await client.end();
}

console.log("Database reset from baseline; applying the current Drizzle schema.");
const result = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/drizzle-kit/bin.js", import.meta.url)),
    "push",
    "--force",
  ],
  {
    stdio: "inherit",
    env: { ...process.env, PATH: safePath },
  },
);
if (result.error) {
  throw new Error("The database was reset, but Drizzle Kit could not start.", { cause: result.error });
}
if (result.status !== 0) {
  throw new Error(`The database was reset, but Drizzle Kit failed (exit ${result.status ?? result.signal}).`);
}

console.log("Development database initialized.");
