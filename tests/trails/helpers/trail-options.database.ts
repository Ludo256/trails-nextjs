import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { afterAll, beforeAll } from "vitest";

const databaseUrl = process.env.TEST_DATABASE_URL;

export function optionDatabaseFixture(table: "trail_statuses" | "trail_condition_tags") {
  const suffix = randomUUID().replaceAll("-", "");
  const schema = `trail_status_test_${suffix}`;
  const role = `trail_status_app_${suffix}`;
  const tenant = randomUUID();
  const otherTenant = randomUUID();
  const status = randomUUID();
  const statusName = randomUUID();
  const newName = randomUUID();
  const updatedName = randomUUID();
  const foreignName = randomUUID();
  const customRole = randomUUID();
  const roleName = randomUUID();
  let admin: ReturnType<typeof postgres>;
  let db: ReturnType<typeof postgres>;

  beforeAll(async () => {
    if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required.");
    admin = postgres(databaseUrl, { max: 1 });
    await admin.unsafe(`CREATE SCHEMA "${schema}"`);
    const url = new URL(databaseUrl);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    db = postgres(url.toString(), { max: 1 });
    await db.unsafe(await readFile("src/db/baseline.sql", "utf8"));
    await admin.unsafe(`CREATE ROLE "${role}" NOLOGIN`);
    await admin.unsafe(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);
    await admin.unsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`);
    await admin.unsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${schema}" TO "${role}"`);

    await db`insert into "user" (id, name, email) values
      ('owner', 'Owner', 'owner@example.test'),
      ('member', 'Member', 'member@example.test'),
      ('outsider', 'Outsider', 'outsider@example.test')`;
    await db`insert into organizations (id, name) values (${tenant}, 'Tenant'), (${otherTenant}, 'Other')`;
    await db`insert into organization_memberships (tenant_id, user_id) values
      (${tenant}, 'owner'), (${tenant}, 'member'), (${otherTenant}, 'outsider')`;
    await db`insert into multilingual_texts (id, tenant_id, en) values
      (${statusName}, ${tenant}, 'Open'), (${newName}, ${tenant}, 'Closed'), (${updatedName}, ${tenant}, 'Updated'),
      (${roleName}, ${tenant}, 'Custom role'), (${foreignName}, ${otherTenant}, 'Other')`;
    await db`insert into roles (tenant_id, name) values (${tenant}, 'owner')`;
    await db`insert into roles (id, tenant_id, name_id) values (${customRole}, ${tenant}, ${roleName})`;
    await db`insert into user_roles (tenant_id, user_id, role_id)
      select ${tenant}::uuid, 'owner', id from roles where tenant_id = ${tenant} and name = 'owner'`;
    await db`insert into user_roles (tenant_id, user_id, role_id) values (${tenant}, 'member', ${customRole})`;
    await db`insert into ${db(table)} (id, tenant_id, name_id) values (${status}, ${tenant}, ${statusName})`;
  }, 30000);

  afterAll(async () => {
    if (db) await db.end();
    if (admin) {
      await admin.begin(async (tx) => {
        await tx`SET LOCAL client_min_messages = warning`;
        await tx.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      });
      await admin.unsafe(`DROP ROLE IF EXISTS "${role}"`);
      await admin.end();
    }
  });

  async function asActor<T>(actor: string, operation: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    return db.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE "${role}"`);
      await tx`select set_config('app.user_id', ${actor}, true), set_config('app.tenant_id', ${tenant}, true)`;
      return operation(tx);
    }) as Promise<T>;
  }

  return { get db() { return db; }, asActor, tenant, status, statusName, newName, updatedName, foreignName, customRole };
}
