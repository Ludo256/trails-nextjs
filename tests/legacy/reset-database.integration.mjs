import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";
import postgres from "postgres";
import { applyDatabaseSchema, readDatabaseSchema } from "../../scripts/database-schema.mjs";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const reset = path.join(root, "scripts/reset-database.mjs");
const databaseUrl = process.env.TEST_DATABASE_URL;

function environment(overrides) {
  const env = { ...process.env, ...overrides };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete env[key];
  }
  return env;
}

function resetDatabase(url, name, overrides = {}, cwd = root) {
  return run(process.execPath, [reset, `--confirm=${name}`], {
    cwd,
    env: environment({ NODE_ENV: "test", DATABASE_URL: url, ...overrides }),
  });
}

test("reset requires an explicit non-production environment, URL and confirmation", async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "trails-reset-env-"));
  try {
    const url = "postgres://localhost:1/disposable";
    await assert.rejects(resetDatabase(url, "disposable", { NODE_ENV: "production" }, folder), /NODE_ENV must/);
    await assert.rejects(resetDatabase(url, "disposable", { NODE_ENV: undefined }, folder), /NODE_ENV must/);
    await assert.rejects(resetDatabase(undefined, "disposable", {}, folder), /DATABASE_URL must/);
    await assert.rejects(resetDatabase(url, "postgres", {}, folder), /maintenance and template/);
    await assert.rejects(run(process.execPath, [reset], {
      cwd: folder,
      env: environment({ NODE_ENV: "test", DATABASE_URL: url }),
    }), /Pass --confirm/);

    await writeFile(path.join(folder, ".env"), `NODE_ENV=production\nDATABASE_URL=${url}\n`);
    await assert.rejects(resetDatabase(undefined, "disposable", { NODE_ENV: undefined }, folder), /NODE_ENV must/);
    await writeFile(path.join(folder, ".env"), `NODE_ENV=development\nDATABASE_URL=${url}\n`);
    await assert.rejects(resetDatabase(undefined, "postgres", { NODE_ENV: undefined }, folder), /maintenance and template/);
    await assert.rejects(resetDatabase(undefined, "disposable", { NODE_ENV: "production" }, folder), /NODE_ENV must/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

async function schemaSnapshot(db) {
  const tables = await db`
    select c.relname, c.relrowsecurity, c.relforcerowsecurity
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname`;
  const columns = await db`
    select table_name, column_name, ordinal_position, data_type, udt_name, is_nullable, column_default
    from information_schema.columns where table_schema = 'public'
    order by table_name, ordinal_position`;
  const constraints = await db`
    select c.relname, x.conname, pg_get_constraintdef(x.oid) as definition
    from pg_constraint x join pg_class c on c.oid = x.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' order by c.relname, x.conname`;
  const indexes = await db`
    select tablename, indexname, indexdef from pg_indexes
    where schemaname = 'public' order by tablename, indexname`;
  const policies = await db`
    select tablename, policyname, permissive, roles, cmd, qual, with_check
    from pg_policies where schemaname = 'public' order by tablename, policyname`;
  const triggers = await db`
    select c.relname, t.tgname, pg_get_triggerdef(t.oid) as definition
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal order by c.relname, t.tgname`;
  const functions = await db`
    select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
      pg_get_functiondef(p.oid) as definition
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' order by p.proname, arguments`;
  return { tables: [...tables], columns: [...columns], constraints: [...constraints],
    indexes: [...indexes], policies: [...policies], triggers: [...triggers], functions: [...functions] };
}

test("reset rebuilds the baseline, clears migrations and rolls back on failure", {
  skip: !databaseUrl,
  timeout: 120000,
}, async () => {
  const admin = postgres(databaseUrl);
  const suffix = randomUUID().replaceAll("-", "");
  const names = [`trails_reset_${suffix}`, `trails_baseline_${suffix}`];
  const created = [];
  let resetDb;
  let baselineDb;
  let brokenFolder;
  let envFolder;
  try {
    for (const name of names) {
      await admin.unsafe(`CREATE DATABASE "${name}"`);
      created.push(name);
    }
    const resetUrl = new URL(databaseUrl);
    resetUrl.pathname = `/${names[0]}`;
    resetUrl.searchParams.delete("options");
    const baselineUrl = new URL(resetUrl);
    baselineUrl.pathname = `/${names[1]}`;
    resetDb = postgres(resetUrl.toString());
    baselineDb = postgres(baselineUrl.toString());

    await applyDatabaseSchema(baselineDb, await readDatabaseSchema());
    const baseline = await schemaSnapshot(baselineDb);
    assert.ok(baseline.tables.length > 0 && baseline.functions.length > 0);
    assert.ok(baseline.policies.length > 0 && baseline.triggers.length > 0 && baseline.indexes.length > 0);

    await resetDb`create schema unrelated`;
    await resetDb`create table unrelated.sentinel (value text)`;
    await resetDb`insert into unrelated.sentinel values ('preserve on failed reset')`;
    envFolder = await mkdtemp(path.join(os.tmpdir(), "trails-reset-dotenv-"));
    await mkdir(path.join(envFolder, "src", "db"), { recursive: true });
    await symlink(path.join(root, "src", "db", "baseline.sql"), path.join(envFolder, "src", "db", "baseline.sql"));
    await mkdir(path.join(envFolder, "drizzle", "migration"), { recursive: true });
    const migrationPath = path.join(envFolder, "drizzle", "migration", "migration.sql");
    await writeFile(migrationPath, "not yet in the baseline");
    await writeFile(path.join(envFolder, ".env"), `NODE_ENV=development\nDATABASE_URL=${resetUrl}\n`);
    await assert.rejects(resetDatabase(resetUrl.toString(), names[0], {}, envFolder), /not included in the schema baseline/);
    assert.equal((await resetDb`select value from unrelated.sentinel`)[0].value, "preserve on failed reset");
    await writeFile(migrationPath, (await readDatabaseSchema())[0].trim());
    await assert.rejects(resetDatabase(resetUrl.toString(), "wrong_name", {}, envFolder), /does not match/);
    assert.equal((await resetDb`select value from unrelated.sentinel`)[0].value, "preserve on failed reset");
    assert.equal(await readFile(migrationPath, "utf8"), (await readDatabaseSchema())[0].trim());

    await resetDatabase(undefined, names[0], { NODE_ENV: undefined }, envFolder);
    assert.deepEqual(await schemaSnapshot(resetDb), baseline);
    assert.deepEqual(await readdir(path.join(envFolder, "drizzle")), []);
    await resetDb`create schema unrelated`;
    await resetDb`create table unrelated.sentinel (value text)`;
    await resetDb`insert into unrelated.sentinel values ('preserve on failed reset')`;

    brokenFolder = await mkdtemp(path.join(os.tmpdir(), "trails-reset-test-"));
    await mkdir(path.join(brokenFolder, "src", "db"), { recursive: true });
    await mkdir(path.join(brokenFolder, "drizzle"), { recursive: true });
    await writeFile(path.join(brokenFolder, "drizzle", "keep.sql"), "keep until success");
    await writeFile(path.join(brokenFolder, "src", "db", "baseline.sql"), "invalid sql;");
    await assert.rejects(resetDatabase(resetUrl.toString(), names[0], {}, brokenFolder));
    assert.equal((await resetDb`select value from unrelated.sentinel`)[0].value, "preserve on failed reset");
    assert.equal(await readFile(path.join(brokenFolder, "drizzle", "keep.sql"), "utf8"), "keep until success");

    await writeFile(path.join(brokenFolder, "src", "db", "baseline.sql"),
      "create table seeded (value text); insert into seeded values ('unexpected');");
    await assert.rejects(resetDatabase(resetUrl.toString(), names[0], {}, brokenFolder), /Schema baseline created data/);
    assert.equal((await resetDb`select value from unrelated.sentinel`)[0].value, "preserve on failed reset");

    await rm(path.join(brokenFolder, "drizzle", "keep.sql"));
    await rm(path.join(brokenFolder, "drizzle"), { recursive: true });
    await symlink(path.join(envFolder, "drizzle"), path.join(brokenFolder, "drizzle"), "dir");
    await assert.rejects(resetDatabase(resetUrl.toString(), names[0], {}, brokenFolder), /not a file or symbolic link/);
    assert.equal((await resetDb`select value from unrelated.sentinel`)[0].value, "preserve on failed reset");

    await resetDatabase(resetUrl.toString(), names[0], {}, envFolder);
    assert.deepEqual(await schemaSnapshot(resetDb), baseline);
    for (const { relname } of baseline.tables) {
      const [result] = await resetDb`select count(*)::int as count from ${resetDb("public")}.${resetDb(relname)}`;
      assert.equal(result.count, 0, `${relname} should be empty`);
    }
    assert.equal((await resetDb`select count(*)::int as count from pg_namespace where nspname = 'unrelated'`)[0].count, 0);
    await resetDb`insert into "user" (id, name, email) values ('reset-user', 'User', 'reset@example.test')`;
    await resetDatabase(resetUrl.toString(), names[0], {}, envFolder);
    assert.deepEqual(await schemaSnapshot(resetDb), baseline);
    assert.equal((await resetDb`select count(*)::int as count from "user"`)[0].count, 0);
  } finally {
    if (resetDb) await resetDb.end();
    if (baselineDb) await baselineDb.end();
    for (const name of created) await admin.unsafe(`DROP DATABASE "${name}"`);
    await admin.end();
    if (brokenFolder) await rm(brokenFolder, { recursive: true, force: true });
    if (envFolder) await rm(envFolder, { recursive: true, force: true });
  }
});
