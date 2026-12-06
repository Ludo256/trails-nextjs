import nextEnv from "@next/env";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set to run database migrations.");
}

const client = postgres(databaseUrl);

try {
  await migrate(drizzle({ client }), { migrationsFolder: "./drizzle" });
} finally {
  await client.end();
}
