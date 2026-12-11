import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, vi } from "vitest";
import { getMocks } from "./option-action-mocks";
import { updateTrailOption } from "@/app/actions/trails/options";

const databaseUrl = process.env.TEST_DATABASE_URL;

export function optionIntegrationFixture(type: "status" | "condition") {
  const mocks = getMocks();
  const table = type === "status" ? "trail_statuses" : "trail_condition_tags";
  const suffix = randomUUID().replaceAll("-", "");
  const schema = `option_integration_${suffix}`;
  const role = `option_app_${suffix}`;
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const customRoleId = randomUUID();
  let admin: ReturnType<typeof postgres>;
  let db: ReturnType<typeof postgres>;
  let app: ReturnType<typeof postgres>;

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
    url.searchParams.set("options", `-csearch_path=${schema} -crole=${role}`);
    app = postgres(url.toString(), { max: 4 });
    mocks.getDb.mockReturnValue(drizzle({ client: app }));

    await db`insert into "user" (id, name, email) values
      ('owner', 'Owner', 'owner@example.test'),
      ('member', 'Member', 'member@example.test'),
      ('outsider', 'Outsider', 'outsider@example.test')`;
    await db`insert into organizations (id, name) values (${tenantId}, 'Tenant'), (${otherTenantId}, 'Other')`;
    await db`insert into organization_memberships (tenant_id, user_id) values
      (${tenantId}, 'owner'), (${tenantId}, 'member'), (${otherTenantId}, 'outsider')`;
    const [roleName] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Staff') returning id`;
    await db`insert into roles (tenant_id, name) values (${tenantId}, 'owner')`;
    await db`insert into roles (id, tenant_id, name_id) values (${customRoleId}, ${tenantId}, ${roleName.id})`;
    await db`insert into user_roles (tenant_id, user_id, role_id)
      select ${tenantId}::uuid, 'owner', id from roles where tenant_id = ${tenantId} and name = 'owner'`;
    await db`insert into user_roles (tenant_id, user_id, role_id) values (${tenantId}, 'member', ${customRoleId})`;
  }, 30000);

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSession.mockResolvedValue({ user: { id: "owner" } });
  });

  afterAll(async () => {
    if (app) await app.end();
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

  function form(kind: "reportOptionSave" | "reportOptionDelete", id?: string) {
    const data = new FormData();
    data.set("kind", kind);
    data.set("tenantId", tenantId);
    data.set("optionType", type);
    if (id) data.set("id", id);
    if (kind === "reportOptionSave") {
      data.set("en", "  Open  ");
      data.set("fr", "  Ouvert  ");
    }
    return data;
  }

  async function submit(data: FormData) {
    return updateTrailOption({ status: "idle" }, data);
  }

  return { get db() { return db; }, table, tenantId, otherTenantId, customRoleId, form, submit };
}
