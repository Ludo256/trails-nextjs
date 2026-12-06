import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import postgres from "postgres";

const databaseUrl = process.env.TEST_DATABASE_URL;

function decodeHtml(value) {
  return value.replace(/&(?:quot|amp|lt|gt|#x27|#x2F|#39);/g, (entity) => ({
    "&quot;": '"', "&amp;": "&", "&lt;": "<", "&gt;": ">", "&#x27;": "'", "&#x2F;": "/", "&#39;": "'",
  })[entity]);
}

function actionFields(html, kind) {
  const form = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)]
    .map((match) => match[0])
    .find((item) => item.includes(`name="kind" value="${kind}"`));
  assert.ok(form, `Missing ${kind} form`);
  const fields = new FormData();
  for (const [input] of form.matchAll(/<input\b[^>]*>/g)) {
    const name = input.match(/\bname="([^"]*)"/)?.[1];
    const value = input.match(/\bvalue="([^"]*)"/)?.[1];
    if (name && (name.startsWith("$ACTION_") || (value !== undefined && ["tenantId", "kind", "optionType", "id", "en", "fr"].includes(name)))) {
      fields.append(decodeHtml(name), decodeHtml(value ?? ""));
    }
  }
  assert.ok([...fields.keys()].some((key) => key.startsWith("$ACTION_")), `Missing action metadata: ${form}`);
  return fields;
}

test("organization members, languages, authorization and auditing", { skip: !databaseUrl, timeout: 120000 }, async (t) => {
  const schema = `organization_test_${randomUUID().replaceAll("-", "")}`;
  const roleName = `${schema}_app`;
  const admin = postgres(databaseUrl);
  const isolatedUrl = new URL(databaseUrl);
  isolatedUrl.searchParams.set("options", `-csearch_path=${schema}`);
  const db = postgres(isolatedUrl.toString());
  let server;
  let output = "";
  let restrictedRoleCreated = false;
  try {
    await admin.unsafe(`CREATE SCHEMA "${schema}"`);
    for (const migration of ["20261205193000_auth", "20261205210000_audit", "20261205220000_user_preferences", "20261205230000_organizations", "20261205233000_organization_onboarding", "20261206000000_trails", "20261206010000_report_options"]) {
      const source = await readFile(`drizzle/${migration}/migration.sql`, "utf8");
      for (const statement of source.split("--> statement-breakpoint")) {
        if (statement.trim()) await db.unsafe(statement);
      }
    }
    await db.unsafe("CREATE TABLE report_status_reference_fixture (status_id uuid NOT NULL REFERENCES statuses(id) ON DELETE RESTRICT)");
    const [privileges] = await admin`select rolsuper or rolcreaterole as can_create_roles from pg_roles where rolname = current_user`;
    if (privileges.can_create_roles) {
      await admin.unsafe(`CREATE ROLE "${roleName}" NOLOGIN`);
      restrictedRoleCreated = true;
      await admin.unsafe(`GRANT USAGE ON SCHEMA "${schema}" TO "${roleName}"`);
      await admin.unsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${roleName}"`);
      await admin.unsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${schema}" TO "${roleName}"`);
      isolatedUrl.searchParams.set("options", `-csearch_path=${schema} -crole=${roleName}`);
    } else {
      t.diagnostic("Cannot create a restricted PostgreSQL role; RLS bypass protection was not exercised.");
    }
    const listener = net.createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const { port } = listener.address();
    await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
    const base = `http://127.0.0.1:${port}`;
    async function startServer() {
      server = spawn("node_modules/.bin/next", ["start", "-H", "127.0.0.1", "-p", String(port)], {
        env: { ...process.env, DATABASE_URL: isolatedUrl.toString(), BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: "integration-test-secret-not-for-production-123" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      server.stdout.on("data", (chunk) => { output += chunk; });
      server.stderr.on("data", (chunk) => { output += chunk; });
      let ready = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        if (server.exitCode !== null) throw new Error(`Test server exited: ${output}`);
        try { await fetch(base); ready = true; break; } catch { await new Promise((resolve) => setTimeout(resolve, 200)); }
      }
      assert.ok(ready, `Test server did not start: ${output}`);
    }
    await startServer();

    async function signup(name) {
      const email = `${name.toLowerCase()}@example.test`;
      const response = await fetch(`${base}/api/auth/sign-up/email`, {
        method: "POST", headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify({ name, email, password: "test-password-123" }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      const body = await response.json();
      return { id: body.user.id, email, cookie: response.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ") };
    }
    const owner = await signup("Owner");
    const manager = await signup("Manager");
    const worker = await signup("Worker");
    server.kill("SIGTERM");
    await once(server, "exit");
    await startServer();
    const candidate = await signup("Candidate");
    const outsider = await signup("Outsider");
    const beforeOnboarding = await fetch(`${base}/dashboard`, { headers: { cookie: owner.cookie } });
    const beforeHtml = await beforeOnboarding.text();
    assert.ok(beforeOnboarding.url.includes("/onboarding") || beforeHtml.includes("/onboarding"));
    const onboarding = await fetch(`${base}/onboarding`, { headers: { cookie: owner.cookie } });
    const onboardingHtml = await onboarding.text();
    assert.ok(onboardingHtml.includes("Set up your organization"));
    const createForm = actionFields(onboardingHtml, "create");
    createForm.set("name", "Mountain");
    const createResponse = await fetch(`${base}/onboarding`, { method: "POST", headers: { cookie: owner.cookie, origin: base }, body: createForm });
    assert.equal(createResponse.status, 200, await createResponse.clone().text());
    const [created] = await db`select id from organizations where name = 'Mountain'`;
    assert.ok(created);
    const tenantId = created.id;
    const [ownerRole] = await db`select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.tenant_id = ${tenantId} and ur.user_id = ${owner.id}`;
    assert.equal(ownerRole.name, "owner");
    const otherTenant = randomUUID();
    await db`insert into organizations (id, name) values (${otherTenant}, 'Other')`;
    await db`insert into roles (tenant_id, name) select ${otherTenant}, unnest(array['owner','admin','staff'])`;
    for (const [user, role] of [[manager, "admin"], [worker, "staff"]]) {
      await db`insert into organization_memberships (tenant_id, user_id) values (${tenantId}, ${user.id})`;
      await db`insert into user_roles (tenant_id, user_id, role_id)
        select ${tenantId}, ${user.id}, id from roles where tenant_id = ${tenantId} and name = ${role}`;
    }
    await db`insert into organization_memberships (tenant_id, user_id) values (${otherTenant}, ${outsider.id})`;
    await db`insert into user_roles (tenant_id, user_id, role_id)
      select ${otherTenant}, ${outsider.id}, id from roles where tenant_id = ${otherTenant} and name = 'owner'`;
    if (restrictedRoleCreated) {
      const restricted = postgres(isolatedUrl.toString());
      try {
        await restricted.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${worker.id}, true), set_config('app.tenant_id', ${tenantId}, true)`;
          const visible = await tx`select user_id from organization_memberships where tenant_id = ${tenantId}`;
          assert.equal(visible.length, 3);
          const hidden = await tx`select id from organizations where id = ${otherTenant}`;
          assert.equal(hidden.length, 0);
          const forbidden = await tx`update organizations set target_languages = array['fr'] where id = ${tenantId} returning id`;
          assert.equal(forbidden.length, 0);
        });
      } finally {
        await restricted.end();
      }
    }
    const url = `${base}/dashboard?module=organization&organization=${tenantId}`;
    async function page(user, target = url) {
      const response = await fetch(target, { headers: { cookie: user.cookie } });
      return response.text();
    }
    async function submit(user, fields) {
      const response = await fetch(url, { method: "POST", headers: { cookie: user.cookie, origin: base }, body: fields });
      assert.equal(response.status, 200, await response.clone().text());
      return response.text();
    }

    const ownerHtml = await page(owner);
    assert.ok(ownerHtml.includes("Mountain"));
    assert.ok(ownerHtml.includes(owner.email) && ownerHtml.includes(worker.email));
    assert.ok(!ownerHtml.includes(outsider.email));
    assert.ok(ownerHtml.includes("Required languages"));
    assert.ok(ownerHtml.includes("Report options"));
    const workerHtml = await page(worker);
    assert.ok(workerHtml.includes(owner.email));
    assert.ok(!workerHtml.includes('name="kind" value="invite"'));
    assert.ok(!workerHtml.includes('name="kind" value="languages"'));
    assert.ok(workerHtml.includes("Report options"));
    assert.ok(!workerHtml.includes('name="kind" value="reportOptionSave"'));
    assert.ok(!(await page(outsider)).includes(owner.email));
    await db`insert into organization_memberships (tenant_id, user_id) values (${otherTenant}, ${owner.id})`;
    await db`insert into user_roles (tenant_id, user_id, role_id)
      select ${otherTenant}, ${owner.id}, id from roles where tenant_id = ${otherTenant} and name = 'staff'`;
    const multiOrgHtml = await page(owner);
    assert.ok(multiOrgHtml.includes(`organization=${otherTenant}`));
    const otherOrgHtml = await page(owner, `${base}/dashboard?module=organization&organization=${otherTenant}`);
    assert.ok(otherOrgHtml.includes(outsider.email));
    assert.ok(!otherOrgHtml.includes(worker.email));
    assert.ok(!otherOrgHtml.includes('name="kind" value="languages"'));
    assert.ok(!(await page(owner, `${base}/dashboard?module=organization&organization=${otherTenant}`)).includes("Ouvert"));
    assert.ok(!(await page(owner, `${base}/dashboard?module=organization&organization=${otherTenant}`)).includes("Open"));
    const reportsHtml = await page(owner, `${base}/dashboard?module=conditions-reports&organization=${tenantId}`);
    assert.ok(reportsHtml.includes(`href="/dashboard?module=organization&amp;organization=${tenantId}"`));

    function reportOptionFields(html, kind, optionType, values = {}) {
      const fields = actionFields(html, kind);
      fields.set("optionType", optionType);
      if (kind === "reportOptionSave" && !("id" in values)) fields.delete("id");
      for (const [key, value] of Object.entries(values)) fields.set(key, value);
      return fields;
    }
    const invalidStatus = reportOptionFields(await page(owner), "reportOptionSave", "status", {
      en: "Open", fr: "",
    });
    assert.ok((await submit(owner, invalidStatus)).includes("required language"));
    assert.equal((await db`select count(*)::int as count from statuses where tenant_id = ${tenantId}`)[0].count, 0);
    const createStatus = reportOptionFields(await page(owner), "reportOptionSave", "status", {
      en: "Open", fr: "Ouvert",
    });
    assert.ok((await submit(owner, createStatus)).includes("Report option saved."));
    let [status] = await db`select s.id, s.name_id, n.en, n.fr from statuses s join multilingual_texts n on n.id = s.name_id where s.tenant_id = ${tenantId}`;
    assert.deepEqual({ en: status.en, fr: status.fr }, { en: "Open", fr: "Ouvert" });
    await db`insert into report_status_reference_fixture (status_id) values (${status.id})`;
    const createCondition = reportOptionFields(await page(manager), "reportOptionSave", "condition", {
      en: "Muddy", fr: "Boueux",
    });
    assert.ok((await submit(manager, createCondition)).includes("Report option saved."));
    const [condition] = await db`select c.id, c.name_id, n.en, n.fr from conditions c join multilingual_texts n on n.id = c.name_id where c.tenant_id = ${tenantId}`;
    assert.deepEqual({ en: condition.en, fr: condition.fr }, { en: "Muddy", fr: "Boueux" });
    const editStatus = reportOptionFields(await page(manager), "reportOptionSave", "status", {
      id: status.id, en: "Open now", fr: "Ouvert maintenant",
    });
    assert.ok((await submit(manager, editStatus)).includes("Report option saved."));
    assert.equal((await db`select en from multilingual_texts where id = ${status.name_id}`)[0].en, "Open now");
    const forbiddenOption = reportOptionFields(await page(worker), "reportOptionSave", "status", {
      en: "Forged", fr: "Falsifié",
    });
    await submit(worker, forbiddenOption);
    assert.equal((await db`select count(*)::int as count from statuses where tenant_id = ${tenantId}`)[0].count, 1);
    const deleteCondition = reportOptionFields(await page(owner), "reportOptionDelete", "condition", {
      id: condition.id,
    });
    assert.ok((await submit(owner, deleteCondition)).includes("Report option saved."));
    assert.equal((await db`select count(*)::int as count from conditions where tenant_id = ${tenantId}`)[0].count, 0);
    assert.equal((await db`select count(*)::int as count from multilingual_texts where id = ${condition.name_id}`)[0].count, 0);
    assert.ok((await db`select id from data_audit_events where entity_type = 'statuses' and entity_id = ${status.id} and actor_id = ${manager.id} and operation = 'create'`).length === 1);
    const blockedDelete = reportOptionFields(await page(owner), "reportOptionDelete", "status", {
      id: status.id,
    });
    assert.ok((await submit(owner, blockedDelete)).includes("This option is used by a report"));
    assert.equal((await db`select count(*)::int as count from statuses where id = ${status.id}`)[0].count, 1);
    await db`delete from report_status_reference_fixture where status_id = ${status.id}`;
    if (restrictedRoleCreated) {
      const restricted = postgres(isolatedUrl.toString());
      try {
        await restricted.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${worker.id}, true), set_config('app.tenant_id', ${tenantId}, true)`;
          assert.equal((await tx`update statuses set name_id = ${status.name_id} where id = ${status.id} returning id`).length, 0);
          assert.equal((await tx`delete from statuses where id = ${status.id} returning id`).length, 0);
        });
      } finally { await restricted.end(); }
    }

    const trailsUrl = `${base}/dashboard?module=trails&organization=${tenantId}`;
    async function trailPage(user) {
      return page(user, trailsUrl);
    }
    async function trailSubmit(user, fields) {
      const response = await fetch(trailsUrl, { method: "POST", headers: { cookie: user.cookie, origin: base }, body: fields });
      assert.equal(response.status, 200, await response.clone().text());
      return response.text();
    }
    function trailFields(html, values = {}) {
      const fields = actionFields(html, "save");
      for (const [key, value] of Object.entries({
        id: "", parentId: "", en: "Ridge", fr: "Crête", difficulty: "hard",
        dogsAllowed: "yes", bikesAllowed: "no", isPublic: "yes", ...values,
      })) fields.set(key, value);
      return fields;
    }
    const initialTrails = await trailPage(owner);
    assert.ok(initialTrails.includes("No active trails yet."));
    assert.ok(!(await trailPage(worker)).includes('name="kind" value="save"'));
    assert.ok((await trailSubmit(owner, trailFields(initialTrails, { fr: " " }))).includes("provide all required translations"));
    assert.ok((await trailSubmit(owner, trailFields(initialTrails, { difficulty: "unknown" }))).includes("provide all required translations"));
    assert.equal((await db`select count(*)::int as count from trails`)[0].count, 0);
    const outsiderTrailsUrl = `${base}/dashboard?module=trails&organization=${otherTenant}`;
    const outsiderFields = trailFields(await page(outsider, outsiderTrailsUrl), { en: "Other", fr: "Autre" });
    const outsiderResponse = await fetch(outsiderTrailsUrl, { method: "POST", headers: { cookie: outsider.cookie, origin: base }, body: outsiderFields });
    assert.equal(outsiderResponse.status, 200);
    const [foreignTrail] = await db`select id from trails where tenant_id = ${otherTenant}`;
    assert.ok(foreignTrail);
    assert.ok((await trailSubmit(owner, trailFields(initialTrails, { parentId: foreignTrail.id }))).includes("parent is unavailable"));
    await trailSubmit(worker, trailFields(initialTrails));
    await trailSubmit(outsider, trailFields(initialTrails));
    assert.equal((await db`select count(*)::int as count from trails where tenant_id = ${tenantId}`)[0].count, 0);
    await trailSubmit(owner, trailFields(initialTrails));
    const [root] = await db`select * from trails where tenant_id = ${tenantId}`;
    assert.equal(root.difficulty, "hard");
    assert.equal(root.dogs_allowed, true);
    assert.equal(root.bikes_allowed, false);
    assert.equal(root.is_public, true);
    const [rootName] = await db`select * from multilingual_texts where id = ${root.name_id}`;
    assert.equal(rootName.fr, "Crête");
    assert.ok((await trailPage(worker)).includes("Ridge"));
    assert.ok(!(await page(outsider, trailsUrl)).includes("Ridge"));
    await trailSubmit(manager, trailFields(await trailPage(manager), {
      parentId: root.id, en: "Child", fr: "Enfant", difficulty: "extreme",
    }));
    const [child] = await db`select * from trails where parent_id = ${root.id}`;
    assert.ok(child);
    await trailSubmit(owner, trailFields(await trailPage(owner), {
      parentId: child.id, en: "Grandchild", fr: "Petit-enfant", difficulty: "moderate",
    }));
    const [grandchild] = await db`select * from trails where parent_id = ${child.id}`;
    assert.ok(grandchild);
    const hierarchyHtml = await trailPage(owner);
    const hierarchy = hierarchyHtml.match(/<aside aria-label="Trail hierarchy"[\s\S]*?<\/aside>/)?.[0];
    assert.ok(hierarchy);
    assert.ok(hierarchy.indexOf(">Ridge</span>") < hierarchy.indexOf(">Child</span>"));
    assert.ok(hierarchy.indexOf(">Child</span>") < hierarchy.indexOf(">Grandchild</span>"));
    assert.equal((hierarchyHtml.match(/name="kind" value="save"/g) ?? []).length, 1);
    assert.equal((hierarchyHtml.match(/name="kind" value="archive"/g) ?? []).length, 1);
    assert.ok((await trailSubmit(owner, trailFields(await trailPage(owner), {
      id: root.id, parentId: grandchild.id,
    }))).includes("would create a cycle"));
    assert.equal((await db`select parent_id from trails where id = ${root.id}`)[0].parent_id, null);
    await trailSubmit(manager, trailFields(await trailPage(manager), {
      id: child.id, parentId: root.id, en: "Child edited", fr: "Enfant modifié", difficulty: "very_hard", bikesAllowed: "yes",
    }));
    const [edited] = await db`select t.difficulty, t.bikes_allowed, n.en from trails t join multilingual_texts n on n.id = t.name_id where t.id = ${child.id}`;
    assert.deepEqual(edited, { difficulty: "very_hard", bikes_allowed: true, en: "Child edited" });
    if (restrictedRoleCreated) {
      const restricted = postgres(isolatedUrl.toString());
      try {
        await restricted.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${worker.id}, true), set_config('app.tenant_id', ${tenantId}, true)`;
          assert.equal((await tx`update trails set is_public = false where id = ${root.id} returning id`).length, 0);
          assert.equal((await tx`delete from trails where id = ${root.id} returning id`).length, 0);
          assert.equal((await tx`update multilingual_texts set en = 'forged' where id = ${root.name_id} returning id`).length, 0);
        });
      } finally { await restricted.end(); }
    }
    const archive = actionFields(await trailPage(owner), "archive");
    archive.set("id", root.id);
    await trailSubmit(worker, archive);
    assert.equal((await db`select count(*)::int as count from trails where tenant_id = ${tenantId} and archived_at is not null`)[0].count, 0);
    await trailSubmit(owner, archive);
    assert.equal((await db`select count(*)::int as count from trails where tenant_id = ${tenantId} and archived_at is not null`)[0].count, 3);
    assert.ok(!(await trailPage(owner)).includes("Child edited"));
    assert.ok((await trailSubmit(owner, trailFields(await trailPage(owner), { parentId: root.id }))).includes("parent is unavailable"));
    assert.ok((await trailSubmit(owner, trailFields(await trailPage(owner), { id: child.id }))).includes("trail or parent is unavailable"));
    const trailAudit = await db`select * from data_audit_events where entity_type = 'trails' and entity_id = ${root.id} order by id`;
    assert.deepEqual(trailAudit.map((event) => [event.operation, event.actor_id]), [["create", owner.id], ["update", owner.id]]);
    assert.ok(trailAudit[1].changes.archived_at.after);
    assert.equal((await db`select count(*)::int as count from data_audit_events where entity_type = 'multilingual_texts' and entity_id = ${root.name_id} and actor_id = ${owner.id}`)[0].count, 1);

    const languages = actionFields(ownerHtml, "languages");
    languages.append("languages", "fr");
    await submit(owner, languages);
    assert.deepEqual((await db`select target_languages from organizations where id = ${tenantId}`)[0].target_languages, ["fr"]);
    const languageAudit = await db`select * from data_audit_events where entity_type = 'organizations' and entity_id = ${tenantId} and operation = 'update'`;
    assert.equal(languageAudit.length, 1);
    assert.equal(languageAudit[0].actor_id, owner.id);
    assert.deepEqual(languageAudit[0].changes.target_languages, { before: ["en", "fr"], after: ["fr"] });

    const invalidLanguages = actionFields(await page(owner), "languages");
    await submit(owner, invalidLanguages);
    assert.deepEqual((await db`select target_languages from organizations where id = ${tenantId}`)[0].target_languages, ["fr"]);
    const forgedLanguages = actionFields(await page(owner), "languages");
    forgedLanguages.append("languages", "en");
    await submit(manager, forgedLanguages);
    assert.deepEqual((await db`select target_languages from organizations where id = ${tenantId}`)[0].target_languages, ["fr"]);
    await trailSubmit(owner, trailFields(await trailPage(owner), { en: "", fr: "Seulement français" }));
    const addEnglish = actionFields(await page(owner), "languages");
    addEnglish.append("languages", "en");
    addEnglish.append("languages", "fr");
    await submit(owner, addEnglish);
    assert.ok((await trailPage(owner)).includes("Missing required translation"));
    const restoreFrench = actionFields(await page(owner), "languages");
    restoreFrench.append("languages", "fr");
    await submit(owner, restoreFrench);

    const forgedAdd = actionFields(ownerHtml, "invite");
    forgedAdd.set("email", candidate.email);
    forgedAdd.set("role", "admin");
    await submit(manager, forgedAdd);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    const outsiderAdd = actionFields(ownerHtml, "invite");
    outsiderAdd.set("email", candidate.email);
    outsiderAdd.set("role", "staff");
    await submit(outsider, outsiderAdd);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    const managerAdd = actionFields(await page(manager), "invite");
    managerAdd.set("email", candidate.email);
    managerAdd.set("role", "staff");
    const managerResponse = await submit(manager, managerAdd);
    const managerLink = managerResponse.match(/https?:\/\/[^"'\\\s]*\/invite#invite=[A-Za-z0-9_-]{43}/)?.[0] ?? "";
    assert.ok(managerLink);
    const token = managerLink.split("#invite=")[1];
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    const invitationRow = await db`select email, token_hash, accepted_at, expires_at from invitations where token_hash = ${createHash("sha256").update(token).digest("hex")}`;
    assert.equal(invitationRow.length, 1);
    assert.equal(invitationRow[0].email, candidate.email);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    async function accept(user, link) {
      const response = await fetch(`${base}/onboarding`, { headers: { cookie: user.cookie } });
      const fields = actionFields(await response.text(), "accept");
      fields.set("invitation", link);
      const result = await fetch(`${base}/onboarding`, { method: "POST", headers: { cookie: user.cookie, origin: base }, body: fields });
      assert.equal(result.status, 200, await result.clone().text());
      return result.text();
    }
    assert.ok((await accept(outsider, managerLink)).includes("This invitation is invalid"));
    const acceptResult = await accept(candidate, managerLink);
    assert.ok(acceptResult.includes("Your organization is ready."), output);
    assert.equal((await db`select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.tenant_id = ${tenantId} and ur.user_id = ${candidate.id}`)[0].name, "staff");
    assert.ok((await accept(candidate, managerLink)).includes("This invitation is invalid"));
    const managerRemove = actionFields(await page(manager), "remove");
    managerRemove.set("userId", candidate.id);
    await submit(manager, managerRemove);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    assert.ok((await accept(candidate, managerLink)).includes("This invitation is invalid"));
    const add = actionFields(ownerHtml, "invite");
    add.set("email", candidate.email);
    add.set("role", "admin");
    const ownerResponse = await submit(owner, add);
    const ownerLink = ownerResponse.match(/https?:\/\/[^"'\\\s]*\/invite#invite=[A-Za-z0-9_-]{43}/)?.[0] ?? "";
    assert.ok(ownerLink);
    await accept(candidate, ownerLink);
    assert.equal((await db`select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.tenant_id = ${tenantId} and ur.user_id = ${candidate.id}`)[0].name, "admin");
    const memberAudit = await db`select * from data_audit_events where entity_type = 'organization_memberships' and entity_id = ${`${tenantId}:${candidate.id}`} order by id`;
    assert.deepEqual(memberAudit.map((item) => [item.operation, item.actor_id]), [["create", candidate.id], ["delete", manager.id], ["create", candidate.id]]);
    const roleAudit = await db`select * from data_audit_events where entity_type = 'user_roles' and entity_id = ${`${tenantId}:${candidate.id}`} order by id`;
    assert.deepEqual(roleAudit.map((item) => [item.operation, item.actor_id]), [["create", candidate.id], ["delete", manager.id], ["create", candidate.id]]);
    const invitationAudit = await db`select changes from data_audit_events where entity_type = 'invitations'`;
    assert.ok(invitationAudit.length >= 4);
    assert.ok(invitationAudit.every((event) => !("token_hash" in event.changes)));

    const remove = actionFields(await page(owner), "remove");
    remove.set("userId", candidate.id);
    await submit(manager, remove);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 1);
    const removeOwner = actionFields(await page(owner), "remove");
    removeOwner.set("userId", owner.id);
    await submit(owner, removeOwner);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${owner.id}`)[0].count, 1);
    const removeCandidate = actionFields(await page(owner), "remove");
    removeCandidate.set("userId", candidate.id);
    await submit(owner, removeCandidate);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    assert.equal((await db`select count(*)::int as count from user_roles where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    const expiring = actionFields(await page(owner), "invite");
    expiring.set("email", candidate.email);
    expiring.set("role", "staff");
    const expiringResponse = await submit(owner, expiring);
    const expiringLink = expiringResponse.match(/https?:\/\/[^"'\\\s]*\/invite#invite=[A-Za-z0-9_-]{43}/)?.[0] ?? "";
    assert.ok(expiringLink);
    const expiringHash = createHash("sha256").update(expiringLink.split("#invite=")[1]).digest("hex");
    await db`update invitations set expires_at = now() - interval '1 second' where token_hash = ${expiringHash}`;
    assert.ok((await accept(candidate, expiringLink)).includes("This invitation is invalid"));
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    await db`insert into organization_memberships (tenant_id, user_id) values (${tenantId}, ${candidate.id})`;
    const removeUnassigned = actionFields(await page(owner), "remove");
    removeUnassigned.set("userId", candidate.id);
    await submit(owner, removeUnassigned);
    assert.equal((await db`select count(*)::int as count from organization_memberships where tenant_id = ${tenantId} and user_id = ${candidate.id}`)[0].count, 0);
    await db`insert into user_preferences (user_id, display_language) values (${owner.id}, 'fr')`;
    const frenchHtml = await page(owner);
    assert.ok(frenchHtml.includes("Langues requises"));
    assert.ok(frenchHtml.includes("Membres"));
  } finally {
    if (server && server.exitCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    await db.end();
    await admin.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    if (restrictedRoleCreated) await admin.unsafe(`DROP ROLE "${roleName}"`);
    await admin.end();
  }
});
