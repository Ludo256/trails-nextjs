import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

function createDatabase() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL must be set to connect to PostgreSQL.");
  }

  return drizzle({ client: postgres(databaseUrl) });
}

let database: ReturnType<typeof createDatabase> | undefined;

export function getDb() {
  database ??= createDatabase();
  return database;
}
