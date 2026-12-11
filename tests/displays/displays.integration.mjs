import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import postgres from "postgres";
import { applyDatabaseSchema, readDatabaseSchema } from "../../scripts/database-schema.mjs";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("displays: tenant isolation, permissions and auditing", { skip: !databaseUrl, timeout: 60000 }, async () => {
  const schema = `displays_test_${randomUUID().replaceAll("-", "")}`;
  const roleName = `${schema}_app`;
  const admin = postgres(databaseUrl);
  const isolatedUrl = new URL(databaseUrl);
  isolatedUrl.searchParams.set("options", `-csearch_path=${schema}`);
  const db = postgres(isolatedUrl.toString());
  let app;
  let roleCreated = false;
  try {
    await admin.unsafe(`CREATE SCHEMA "${schema}"`);
    await applyDatabaseSchema(db, await readDatabaseSchema());

    const [privileges] = await admin`select rolsuper or rolcreaterole as can from pg_roles where rolname = current_user`;
    let client = db;
    if (privileges.can) {
      await admin.unsafe(`CREATE ROLE "${roleName}" NOLOGIN`);
      roleCreated = true;
      await admin.unsafe(`GRANT USAGE ON SCHEMA "${schema}" TO "${roleName}"`);
      await admin.unsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${roleName}"`);
      isolatedUrl.searchParams.set("options", `-csearch_path=${schema} -crole=${roleName}`);
      app = postgres(isolatedUrl.toString());
      client = app;
    }

    const tenantId = randomUUID();
    const otherTenantId = randomUUID();
    await db`insert into "user" (id, name, email) values
      ('d-owner', 'Owner', 'd-owner@example.test'), ('d-staff', 'Staff', 'd-staff@example.test'),
      ('d-reader', 'Reader', 'd-reader@example.test'), ('d-other', 'Other', 'd-other@example.test')`;
    await db`insert into organizations (id, name) values (${tenantId}, 'Park'), (${otherTenantId}, 'Other')`;
    await db`insert into roles (tenant_id, name) values (${tenantId}, 'owner'), (${otherTenantId}, 'owner')`;
    const [{ id: nameId }] = await db`insert into multilingual_texts (tenant_id, en, fr) values (${tenantId}, 'Trail', 'Sentier') returning id`;
    const [{ id: staffName }] = await db`insert into multilingual_texts (tenant_id, en, fr) values (${tenantId}, 'Staff', 'Personnel') returning id`;
    const [{ id: readerName }] = await db`insert into multilingual_texts (tenant_id, en, fr) values (${tenantId}, 'Reader', 'Lecteur') returning id`;
    await db`insert into roles (tenant_id, name_id, displays_update) values (${tenantId}, ${staffName}, true)`;
    await db`insert into roles (tenant_id, name_id, displays_read) values (${tenantId}, ${readerName}, true)`;
    const [{ id: trailId }] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${tenantId}, ${nameId}, 'easy', true, false, true) returning id`;
    const [{ id: staffRole }] = await db`select id from roles where tenant_id = ${tenantId} and name_id = ${staffName}`;
    const [{ id: readerRole }] = await db`select id from roles where tenant_id = ${tenantId} and name_id = ${readerName}`;
    await db`insert into organization_memberships (tenant_id, user_id) values
      (${tenantId}, 'd-owner'), (${tenantId}, 'd-staff'), (${tenantId}, 'd-reader'), (${otherTenantId}, 'd-other')`;
    await db`insert into user_roles (tenant_id, user_id, role_id) select ${tenantId}, 'd-owner', id from roles where tenant_id = ${tenantId} and name = 'owner'`;
    await db`insert into user_roles (tenant_id, user_id, role_id) values (${tenantId}, 'd-staff', ${staffRole})`;
    await db`insert into user_roles (tenant_id, user_id, role_id) values (${tenantId}, 'd-reader', ${readerRole})`;
    await db`insert into user_roles (tenant_id, user_id, role_id) select ${otherTenantId}, 'd-other', id from roles where tenant_id = ${otherTenantId} and name = 'owner'`;

    const as = (userId, tenant, work) => client.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${userId}, true), set_config('app.tenant_id', ${tenant}, true)`;
      return work(tx);
    });

    const [{ id: displayNameId }] = await db`insert into multilingual_texts (tenant_id, en, fr) values (${tenantId}, 'Entrance board', 'Tableau d’entrée') returning id`;
    const displayId = await as("d-owner", tenantId, async (tx) => {
      const [display] = await tx`insert into displays (tenant_id, name_id, show_status, show_comments, show_description,
        show_last_updated, show_difficulty, show_dogs_allowed, show_bikes_allowed)
        values (${tenantId}, ${displayNameId}, true, false, false, true, true, false, false) returning id`;
      await tx`insert into display_trails (tenant_id, display_id, trail_id, position) values (${tenantId}, ${display.id}, ${trailId}, 0)`;
      return display.id;
    });

    const [{ public_id: publicId }] = await db`select public_id from displays where id = ${displayId}`;
    assert.match(publicId, /^[0-9a-f]{16}$/);
    assert.equal((await db`select is_public from displays where id = ${displayId}`)[0].is_public, true);
    await assert.rejects(db`update displays set public_id = 'aaaaaaaaaaaaaaaa' where id = ${displayId}`, /cannot be changed/);
    await db`update displays set show_comments = false where id = ${displayId}`;
    assert.equal((await db`select public_id from displays where id = ${displayId}`)[0].public_id, publicId);

    await assert.rejects(as("d-staff", tenantId, (tx) => tx`insert into multilingual_texts (tenant_id, en, fr) values (${tenantId}, 'Nope', 'Non')`));
    await assert.rejects(db`insert into displays (tenant_id, name_id, show_status, show_comments, show_description,
      show_last_updated, show_difficulty, show_dogs_allowed, show_bikes_allowed)
      values (${tenantId}, ${displayNameId}, true, true, true, true, true, true, true)`, /unique/i);
    await assert.rejects(db`delete from multilingual_texts where id = ${displayNameId}`, /foreign key|violates/i);

    if (privileges.can) {
      assert.equal((await as("d-staff", tenantId, (tx) => tx`update displays set show_comments = true where id = ${displayId} returning id`)).length, 1);
      assert.equal((await as("d-staff", tenantId, (tx) => tx`update multilingual_texts set fr = 'Tableau' where id = ${displayNameId} returning id`)).length, 1);
      assert.equal((await as("d-staff", tenantId, (tx) => tx`delete from displays where id = ${displayId} returning id`)).length, 0);
      assert.equal((await as("d-reader", tenantId, (tx) => tx`select id from displays where id = ${displayId}`)).length, 1);
      assert.equal((await as("d-reader", tenantId, (tx) => tx`update displays set show_comments = true where id = ${displayId} returning id`)).length, 0);
      assert.equal((await as("d-other", otherTenantId, (tx) => tx`select id from displays`)).length, 0);
      await assert.rejects(as("d-other", otherTenantId, (tx) => tx`insert into display_trails (tenant_id, display_id, trail_id, position)
        values (${otherTenantId}, ${displayId}, ${trailId}, 1)`));
    }

    const events = await db`select entity_type, operation from data_audit_events where entity_type in ('displays', 'display_trails') order by id`;
    assert.ok(events.some((e) => e.entity_type === "displays" && e.operation === "create"));
    assert.ok(events.some((e) => e.entity_type === "display_trails" && e.operation === "create"));

    const [{ display: publicDisplay }] = await db`select get_public_display(${publicId}) as display`;
    assert.equal(publicDisplay.nameEn, "Entrance board");
    assert.equal(publicDisplay.nameFr, "Tableau");
    assert.equal(publicDisplay.trails.length, 1);
    assert.equal(publicDisplay.trails[0].trailEn, "Trail");
    assert.equal(publicDisplay.trails[0].effectiveAt, null);
    await db`update displays set is_public = false where id = ${displayId}`;
    assert.equal((await db`select get_public_display(${publicId}) as display`)[0].display, null);
    const [{ display: internalDisplay }] = await as("d-reader", tenantId, (tx) => tx`select get_public_display(${publicId}) as display`);
    assert.equal(internalDisplay.nameEn, "Entrance board");
    assert.equal((await db`select get_public_display('0000000000000000') as display`)[0].display, null);
    await db`update trails set is_public = false where id = ${trailId}`;
    assert.equal((await db`select get_public_display(${publicId}) as display`)[0].display.trails.length, 0);

    await db`delete from displays where id = ${displayId}`;
    assert.equal((await db`select count(*)::int as n from display_trails`)[0].n, 0);
  } finally {
    await app?.end();
    await db.end();
    await admin.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    if (roleCreated) await admin.unsafe(`DROP ROLE IF EXISTS "${roleName}"`).catch(() => {});
    await admin.end();
  }
});
