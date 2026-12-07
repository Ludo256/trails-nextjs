import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import postgres from "postgres";

const databaseUrl = process.env.TEST_DATABASE_URL;

test("dashboard navigation and authentication auditing", { skip: !databaseUrl, timeout: 120000 }, async () => {
  const schema = `audit_test_${randomUUID().replaceAll("-", "")}`;
  const admin = postgres(databaseUrl);
  const isolatedUrl = new URL(databaseUrl);
  isolatedUrl.searchParams.set("options", `-csearch_path=${schema}`);
  const db = postgres(isolatedUrl.toString());
  let server;
  let output = "";

  try {
    await admin.unsafe(`CREATE SCHEMA "${schema}"`);
    for (const migration of [
      "20261205193000_auth",
      "20261205210000_audit",
      "20261205220000_user_preferences",
      "20261205230000_organizations",
      "20261205233000_organization_onboarding",
      "20261206000000_trails",
      "20261206010000_report_options",
      "20261206020000_custom_roles",
      "20261206030000_condition_reports",
    ]) {
      const source = await readFile(`drizzle/${migration}/migration.sql`, "utf8");
      for (const statement of source.split("--> statement-breakpoint")) {
        if (statement.trim()) await db.unsafe(statement);
      }
    }

    const listener = net.createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const { port } = listener.address();
    await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
    const base = `http://127.0.0.1:${port}`;
    server = spawn("node_modules/.bin/next", ["start", "-H", "127.0.0.1", "-p", String(port)], {
      env: {
        ...process.env,
        DATABASE_URL: isolatedUrl.toString(),
        BETTER_AUTH_URL: base,
        BETTER_AUTH_SECRET: "integration-test-secret-not-for-production-123",
        AUDIT_CLIENT_IP_HEADER: "x-test-client-ip",
        AUDIT_COUNTRY_HEADER: "x-test-country",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", (chunk) => { output += chunk; });
    server.stderr.on("data", (chunk) => { output += chunk; });

    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error(`Test server exited: ${output}`);
      try {
        await fetch(base);
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    assert.ok(ready, `Test server did not start: ${output}`);

    async function post(path, body, cookie, extraHeaders = {}) {
      return fetch(`${base}/api/auth/${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: base,
          "user-agent": "audit-integration-test",
          "x-test-client-ip": "203.0.113.42",
          "x-test-country": "ca",
          ...extraHeaders,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      });
    }

    const email = "audit-test@example.test";
    const password = "test-password-123";
    const signup = await post("sign-up/email", { name: "Original", email, password });
    assert.equal(signup.status, 200, await signup.clone().text());
    const signupBody = await signup.json();
    const actor = signupBody.user.id;
    let cookie = signup.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");
    assert.ok(cookie);
    await db.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${actor}, true)`;
      await tx`select create_organization(${randomUUID()}::uuid, 'Audit Test')`;
    });

    const destinations = [
      ["trails", "Trails"],
      ["conditions-reports", "Conditions Reports"],
      ["timeline", "Timeline"],
      ["displays", "Displays"],
      ["organization", "Organization"],
    ];
    for (const [id, label] of destinations) {
      const dashboard = await fetch(`${base}/dashboard?module=${id}`, { headers: { cookie } });
      assert.equal(dashboard.status, 200);
      const html = await dashboard.text();
      assert.match(html, /aria-label="Workspace modules"/);
      const selectedLink = html.match(/<a[^>]*aria-current="page"[^>]*>/);
      assert.ok(selectedLink?.[0].includes(`href="/dashboard?module=${id}"`));
      assert.ok(html.includes(`id="module-heading" class=`));
      assert.ok(html.includes(`>${id === "organization" ? "Members" : label}</h1>`));
      assert.ok(html.includes('aria-label="User preferences: Original"'));
      assert.ok(!html.includes("Your workspace"));
      assert.ok(!html.includes("Manage your trails and organization from your workspace."));
      if (id === "organization" || id === "trails" || id === "conditions-reports") {
        assert.ok(html.includes("Audit Test"));
      }
      if (id === "conditions-reports") {
        assert.ok(!html.includes("Coming soon"));
        assert.ok(html.includes("Create an active trail before publishing a condition report."));
      } else if (id === "organization" || id === "trails") {
        assert.ok(!html.includes("Coming soon"));
      } else {
        assert.ok(html.includes("Coming soon"));
      }
    }
    const defaultDashboard = await fetch(`${base}/dashboard`, { headers: { cookie } });
    const defaultHtml = await defaultDashboard.text();
    assert.ok(defaultHtml.match(/<a[^>]*aria-current="page"[^>]*>/)?.[0].includes('href="/dashboard?module=trails"'));

    await db.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${actor}, true)`;
      await tx`insert into user_preferences (user_id, display_language) values (${actor}, 'fr')`;
    });
    const frenchDashboard = await fetch(`${base}/dashboard`, { headers: { cookie } });
    const frenchDashboardHtml = await frenchDashboard.text();
    assert.ok(frenchDashboardHtml.includes("Sentiers"));
    assert.ok(frenchDashboardHtml.includes("Préférences utilisateur"));
    const frenchHome = await fetch(base, { headers: { cookie } });
    assert.ok((await frenchHome.text()).includes("De belles journées sur les sentiers."));
    const frenchLogin = await fetch(`${base}/login`, { headers: { cookie } });
    assert.ok((await frenchLogin.text()).includes("Adresse courriel"));

    const invalidDashboard = await fetch(`${base}/dashboard?module=unknown`, { headers: { cookie } });
    const invalidHtml = await invalidDashboard.text();
    assert.ok(invalidHtml.includes("This page could not be found."));
    assert.ok(!invalidHtml.includes('aria-label="Workspace modules"'));
    const signedOutDashboard = await fetch(`${base}/dashboard`, { redirect: "manual" });
    if (signedOutDashboard.status === 200) {
      const signedOutHtml = await signedOutDashboard.text();
      assert.ok(signedOutHtml.includes("/login"));
      assert.ok(!signedOutHtml.includes('aria-label="Workspace modules"'));
    } else {
      assert.equal(signedOutDashboard.status, 307);
      assert.equal(signedOutDashboard.headers.get("location"), "/login");
    }

    const update = await post("update-user", { name: "Changed" }, cookie);
    assert.equal(update.status, 200, await update.clone().text());
    const invalidPasswordChange = await post("change-password", {
      currentPassword: "wrong-password",
      newPassword: "new-password-123",
    }, cookie);
    assert.equal(invalidPasswordChange.status, 400);
    const passwordChange = await post("change-password", {
      currentPassword: password,
      newPassword: "new-password-123",
    }, cookie);
    assert.equal(passwordChange.status, 200, await passwordChange.clone().text());
    const signout = await post("sign-out", {}, cookie);
    assert.equal(signout.status, 200);

    const failed = await post("sign-in/email", { email, password: "incorrect" }, null, {
      "x-test-client-ip": "not-an-ip",
    });
    assert.equal(failed.status, 401);
    const login = await post("sign-in/email", { email, password: "new-password-123" });
    assert.equal(login.status, 200, await login.clone().text());
    cookie = login.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");
    assert.ok(cookie);

    const changes = await db`select * from data_audit_events where entity_type = 'user' order by id`;
    assert.equal(changes.length, 2);
    assert.equal(changes[0].actor_id, actor);
    assert.equal(changes[0].entity_id, actor);
    assert.equal(changes[0].operation, "create");
    assert.deepEqual(changes[0].changes.name, { after: "Original" });
    assert.equal(changes[1].actor_id, actor);
    assert.equal(changes[1].operation, "update");
    assert.deepEqual(changes[1].changes.name, { before: "Original", after: "Changed" });
    assert.deepEqual(Object.keys(changes[1].changes).sort(), ["name", "updated_at"]);
    const preferenceChanges = await db`
      select * from data_audit_events where entity_type = 'user_preferences' order by id
    `;
    assert.equal(preferenceChanges.length, 1);
    assert.equal(preferenceChanges[0].actor_id, actor);
    assert.equal(preferenceChanges[0].entity_id, actor);
    assert.deepEqual(preferenceChanges[0].changes.display_language, { after: "fr" });

    const auth = await db`select * from authentication_audit_events order by id`;
    assert.deepEqual(auth.map((row) => [row.event, row.outcome]), [
      ["sign_up", "success"], ["change_password", "failure"], ["change_password", "success"],
      ["sign_out", "success"], ["sign_in", "failure"], ["sign_in", "success"],
    ]);
    assert.equal(auth[0].actor_id, actor);
    assert.equal(auth[1].actor_id, actor);
    assert.equal(auth[3].actor_id, actor);
    assert.equal(auth[4].actor_id, null);
    assert.equal(auth[4].identifier, email);
    assert.equal(auth[4].ip_address, null);
    assert.equal(auth[5].actor_id, actor);
    assert.equal(auth[5].ip_address, "203.0.113.42");
    assert.equal(auth[5].country, "CA");
    assert.equal(auth[5].user_agent, "audit-integration-test");
    assert.ok(!JSON.stringify([...changes, ...auth], (_, value) => typeof value === "bigint" ? value.toString() : value).includes(password));

    await assert.rejects(db.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${actor}, true)`;
      await tx`update "user" set name = 'Rolled back' where id = ${actor}`;
      throw new Error("rollback test");
    }), /rollback test/);
    const afterRollback = await db`select * from data_audit_events where entity_type = 'user' order by id`;
    assert.equal(afterRollback.length, 2);
    const users = await db`select name from "user" where id = ${actor}`;
    assert.equal(users[0].name, "Changed");

    const otherId = randomUUID();
    await db`insert into "user" (id, name, email) values (${otherId}, 'Before', 'other@example.test')`;
    await db`update "user" set name = 'Before' where id = ${otherId}`;
    await db.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${actor}, true)`;
      await tx`update "user" set name = 'After' where id = ${otherId}`;
      await tx`delete from "user" where id = ${otherId}`;
    });
    const otherChanges = await db`select * from data_audit_events where entity_id = ${otherId} order by id`;
    assert.deepEqual(otherChanges.map((row) => row.operation), ["create", "update", "delete"]);
    assert.equal(otherChanges[0].actor_id, null);
    assert.equal(otherChanges[1].actor_id, actor);
    assert.equal(otherChanges[2].actor_id, actor);
    assert.deepEqual(otherChanges[1].changes, { name: { before: "Before", after: "After" } });
    assert.deepEqual(otherChanges[2].changes.name, { before: "After" });
    await assert.rejects(db`delete from data_audit_events`, /append-only/);
    await assert.rejects(db`truncate authentication_audit_events`, /append-only/);
  } finally {
    if (server && server.exitCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    await db.end();
    await admin.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});
