import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile, cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";
import postgres from "postgres";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const script = path.join(root, "scripts/reset-database.mjs");

function reset(args, env, cwd = root) {
  return run(process.execPath, [script, ...args], {
    cwd,
    env: { ...process.env, ...env },
    timeout: 120000,
  });
}

test("reset requires development, a URL and explicit confirmation", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "trails-reset-env-"));
  try {
    const url = "postgres://localhost:1/disposable";
    await assert.rejects(reset(["--confirm=disposable"], { NODE_ENV: "production", DATABASE_URL: url }, folder), /NODE_ENV must be development/);
    await assert.rejects(reset(["--confirm=disposable"], { NODE_ENV: "test", DATABASE_URL: url }, folder), /NODE_ENV must be development/);
    await assert.rejects(reset(["--confirm=disposable"], { NODE_ENV: "development", DATABASE_URL: "" }, folder), /DATABASE_URL must/);
    await assert.rejects(reset([], { NODE_ENV: "development", DATABASE_URL: url }, folder), /Pass --confirm/);
    await assert.rejects(reset(["--confirm=postgres"], { NODE_ENV: "development", DATABASE_URL: url }, folder), /maintenance or template/);

    await writeFile(path.join(folder, ".env"), `NODE_ENV=development\nDATABASE_URL=${url}\n`);
    const env = { ...process.env };
    delete env.NODE_ENV;
    delete env.DATABASE_URL;
    await assert.rejects(run(process.execPath, [script, "--confirm=postgres"], { cwd: folder, env }), /maintenance or template/);
    await assert.rejects(reset(["--confirm=disposable"], { NODE_ENV: "production", DATABASE_URL: url }, folder), /NODE_ENV must be development/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("reset wipes the disposable database and applies the current schema", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120000,
}, async () => {
  const admin = postgres(process.env.TEST_DATABASE_URL, { max: 1 });
  const name = `trails_reset_${randomUUID().replaceAll("-", "")}`;
  let db;
  let created = false;
  let project;
  try {
    await admin`CREATE DATABASE ${admin(name)}`;
    created = true;
    const url = new URL(process.env.TEST_DATABASE_URL);
    url.pathname = `/${name}`;
    db = postgres(url.toString(), { max: 1 });
    project = await mkdtemp(path.join(os.tmpdir(), "trails-reset-project-"));
    await mkdir(path.join(project, "src"), { recursive: true });
    await cp(path.join(root, "src", "db"), path.join(project, "src", "db"), { recursive: true });
    await cp(path.join(root, "drizzle.config.ts"), path.join(project, "drizzle.config.ts"));
    await cp(path.join(root, "package.json"), path.join(project, "package.json"));
    await symlink(path.join(root, "node_modules"), path.join(project, "node_modules"));
    await writeFile(path.join(project, ".env"), `NODE_ENV=development\nDATABASE_URL=${url}\n`);
    await writeFile(path.join(project, "src/db/schema/reset-test.ts"),
      'import { pgTable, text } from "drizzle-orm/pg-core";\nexport const resetTest = pgTable("reset_test", { id: text("id").primaryKey() });\n');
    await appendFile(path.join(project, "src/db/schema.ts"), '\nexport * from "./schema/reset-test.js";\n');
    await db`CREATE SCHEMA other`;
    await db`CREATE TABLE other.sentinel (value text)`;
    await assert.rejects(reset(["--confirm=wrong"], { NODE_ENV: "development", DATABASE_URL: url.toString() }), /does not match/);
    assert.equal((await db`SELECT to_regclass('other.sentinel') AS name`)[0].name, "other.sentinel");

    for (let i = 0; i < 2; i++) {
      await reset([`--confirm=${name}`], { NODE_ENV: undefined, DATABASE_URL: undefined }, project);
      assert.equal((await db`SELECT to_regclass('other.sentinel') AS name`)[0].name, null);
      assert.equal((await db`SELECT to_regclass('public.user_preferences') AS name`)[0].name, "user_preferences");
      assert.equal((await db`SELECT to_regclass('public.reset_test') AS name`)[0].name, "reset_test");
      assert.ok((await db`SELECT 1 FROM pg_trigger WHERE tgname = 'user_audit_changes'`).length);
      assert.ok((await db`SELECT 1 FROM pg_proc WHERE proname = 'organization_can'`).length);
      assert.ok((await db`SELECT 1 FROM pg_policies WHERE policyname = 'organizations_select'`).length);
      assert.ok((await db`SELECT 1 FROM pg_constraint WHERE conname = 'user_preferences_display_language_check'`).length);
      await db`INSERT INTO "user" (id, name, email) VALUES ('test', 'Test', 'test@example.com')`;
      assert.equal((await db`SELECT count(*)::int AS count FROM data_audit_events WHERE entity_type = 'user'`)[0].count, 1);
      await assert.rejects(db`INSERT INTO user_preferences (user_id, display_language) VALUES ('test', 'invalid')`, /check constraint/);
    }
  } finally {
    if (db) await db.end();
    if (created) await admin`DROP DATABASE ${admin(name)}`;
    await admin.end();
    if (project) await rm(project, { recursive: true, force: true });
  }
});
