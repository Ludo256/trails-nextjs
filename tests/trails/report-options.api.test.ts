import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail updates HTTP API", () => {
  const suffix = randomUUID().replaceAll("-", "");
  const schema = `options_api_${suffix}`;
  const role = `options_api_role_${suffix}`;
  const outputDir = resolve(".next/api-tests", suffix);
  const lockDir = resolve(".next/api-tests/.lock");
  const nextEnvPath = resolve("next-env.d.ts");
  const tenantId = randomUUID();
  let admin: ReturnType<typeof postgres> | undefined;
  let db: ReturnType<typeof postgres> | undefined;
  let server: ChildProcess | undefined;
  let spawnError: Error | undefined;
  let schemaCreated = false;
  let roleCreated = false;
  let outputDirCreated = false;
  let lockCreated = false;
  let originalNextEnv: string | undefined;
  let generatedNextEnv: string | undefined;
  let baseUrl: string;
  let ownerCookie: string;
  let memberCookie: string;
  let outsiderCookie: string;
  let output = "";

  async function request(path: string, init: RequestInit = {}) {
    return fetch(`${baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(15000) });
  }

  async function signUp(name: string) {
    const response = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify({ name, email: `${name}-${suffix}@example.test`, password: "example-password" }),
    });
    if (!response.ok) throw new Error(`API test sign-up failed: ${response.status} ${await response.text()}\n${output}`);
    const user = await response.json() as { user: { id: string } };
    const sessionCookie = response.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="));
    if (!sessionCookie) throw new Error("API test sign-up did not set a session cookie.");
    return { id: user.user.id, cookie: sessionCookie.split(";", 1)[0] };
  }

  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required.");
    if (!process.env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is required for API tests.");
    await mkdir(resolve(".next/api-tests"), { recursive: true });
    try {
      await mkdir(lockDir);
      lockCreated = true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") {
        throw new Error("Another API test run holds .next/api-tests/.lock. If it was interrupted, remove the stale lock directory.", { cause: error });
      }
      throw error;
    }
    admin = postgres(process.env.TEST_DATABASE_URL, { max: 1, connect_timeout: 10 });
    await admin.unsafe(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    const url = new URL(process.env.TEST_DATABASE_URL);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    db = postgres(url.toString(), { max: 1, connect_timeout: 10 });
    await db.unsafe(await readFile("src/db/baseline.sql", "utf8"));
    await admin.unsafe(`CREATE ROLE "${role}" NOLOGIN`);
    roleCreated = true;
    await admin.unsafe(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);
    await admin.unsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`);
    await admin.unsafe(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${schema}" TO "${role}"`);
    url.searchParams.set("options", `-csearch_path=${schema} -crole=${role}`);

    originalNextEnv = await readFile(nextEnvPath, "utf8");
    await mkdir(outputDir);
    outputDirCreated = true;

    const port = await new Promise<number>((done, reject) => {
      const socket = createServer();
      socket.once("error", reject);
      socket.listen(0, "127.0.0.1", () => {
        const address = socket.address();
        if (!address || typeof address === "string") {
          socket.close();
          reject(new Error("Could not allocate test port."));
          return;
        }
        socket.close((error) => error ? reject(error) : done(address.port));
      });
    });
    baseUrl = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
      env: {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: url.toString(),
        BETTER_AUTH_URL: baseUrl,
        API_TEST_ID: suffix,
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.on("error", (error) => { spawnError = error; });
    const capture = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-16000); };
    server.stdout?.on("data", capture);
    server.stderr?.on("data", capture);

    const deadline = Date.now() + 45000;
    let ready = false;
    while (Date.now() < deadline) {
      if (spawnError) throw new Error(`Could not start API test server: ${output}`, { cause: spawnError });
      if (server.exitCode !== null || server.signalCode !== null) {
        throw new Error(`API test server exited (${server.exitCode ?? server.signalCode}): ${output}`);
      }
      try {
        const response = await fetch(`${baseUrl}/api/auth/get-session`, { signal: AbortSignal.timeout(4000) });
        if (!response.ok) throw new Error(`API test server returned ${response.status} during startup: ${output}`);
        ready = true;
        break;
      } catch (error) {
        if (!(error instanceof TypeError) && !(error instanceof DOMException && error.name === "TimeoutError")) throw error;
      }
      await delay(250);
    }
    if (!ready) throw new Error(`API test server did not become ready within 45 seconds: ${output}`);

    const currentNextEnv = await readFile(nextEnvPath, "utf8");
    if (currentNextEnv.includes(`.next/api-tests/${suffix}/dev/types/routes.d.ts`)) {
      generatedNextEnv = currentNextEnv;
    }

    const owner = await signUp("owner");
    const member = await signUp("member");
    const outsider = await signUp("outsider");
    ownerCookie = owner.cookie;
    memberCookie = member.cookie;
    outsiderCookie = outsider.cookie;
    await db`insert into organizations (id, name) values (${tenantId}, 'API organization')`;
    await db`insert into organization_memberships (tenant_id, user_id) values
      (${tenantId}, ${owner.id}), (${tenantId}, ${member.id})`;
    await db`insert into roles (tenant_id, name) values (${tenantId}, 'owner')`;
    await db`insert into user_roles (tenant_id, user_id, role_id)
      select ${tenantId}::uuid, ${owner.id}, id from roles where tenant_id = ${tenantId} and name = 'owner'`;
    const [staffName] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Read only') returning id`;
    const [staffRole] = await db`insert into roles
      (tenant_id, name_id, trails_read, trail_condition_updates_read, trail_statuses_read, trail_condition_tags_read)
      values (${tenantId}, ${staffName.id}, true, true, true, true) returning id`;
    await db`insert into user_roles (tenant_id, user_id, role_id) values (${tenantId}, ${member.id}, ${staffRole.id})`;
  }, 90000);

  afterAll(async () => {
    const errors: unknown[] = [];
    async function attempt(action: () => Promise<void>) {
      try { await action(); } catch (error) { errors.push(error); }
    }
    await attempt(async () => {
      if (server && server.exitCode === null && server.signalCode === null && server.pid) {
        const child = server;
        await new Promise<void>((done, reject) => {
          const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
          child.once("exit", () => { clearTimeout(timeout); done(); });
          if (!child.kill("SIGTERM")) {
            clearTimeout(timeout);
            reject(new Error("Could not stop API test server."));
          }
        });
      }
    });
    await attempt(async () => { if (db) await db.end({ timeout: 5 }); });
    await attempt(async () => {
      if (!admin) return;
      try {
        if (schemaCreated) {
          await admin.begin(async (tx) => {
            await tx`SET LOCAL client_min_messages = warning`;
            await tx.unsafe(`DROP SCHEMA "${schema}" CASCADE`);
          });
        }
        if (roleCreated) await admin.unsafe(`DROP ROLE "${role}"`);
      } finally {
        await admin.end({ timeout: 5 });
      }
    });
    await attempt(async () => {
      if (originalNextEnv && !generatedNextEnv) {
        const current = await readFile(nextEnvPath, "utf8");
        if (current.includes(`.next/api-tests/${suffix}/dev/types/routes.d.ts`)) generatedNextEnv = current;
      }
      if (originalNextEnv && generatedNextEnv && await readFile(nextEnvPath, "utf8") === generatedNextEnv) {
        await writeFile(nextEnvPath, originalNextEnv);
      }
    });
    await attempt(async () => {
      if (outputDirCreated) await rm(outputDir, { recursive: true, force: true });
    });
    await attempt(async () => {
      if (lockCreated) await rmdir(lockDir);
    });
    if (errors.length) throw new AggregateError(errors, "API test cleanup failed.");
  }, 30000);

  test.each(["statuses", "condition-tags"])("%s enforces authentication, validation and authorization over HTTP", async (resource) => {
    const root = `/api/trails/${resource}`;
    expect((await request(`${root}?tenantId=${tenantId}`)).status).toBe(401);
    const invalid = await request(root, { headers: { cookie: ownerCookie } });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ status: "invalid" });
    expect((await request(`${root}?tenantId=${tenantId}`, { headers: { cookie: outsiderCookie } })).status).toBe(403);
    expect((await request(root, {
      method: "POST",
      headers: { cookie: memberCookie, "content-type": "application/json" },
      body: JSON.stringify({ tenantId, en: "Open", fr: "Ouvert" }),
    })).status).toBe(403);
  }, 30000);

  test.each(["statuses", "condition-tags"])("%s supports authenticated CRUD over HTTP", async (resource) => {
    const root = `/api/trails/${resource}`;
    for (const body of [{ tenantId, en: "bad\0name", fr: "Ouvert" }, { tenantId, en: "Open", fr: "bad\0name" }]) {
      const invalid = await request(root, {
        method: "POST", headers: { cookie: ownerCookie, "content-type": "application/json" }, body: JSON.stringify(body),
      });
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ status: "invalid" });
    }
    const created = await request(root, {
      method: "POST",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ tenantId, en: "Open", fr: "Ouvert" }),
    });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { id } = await created.json() as { id: string };
    const item = `${root}/${id}`;
    for (const body of [{ tenantId, en: "bad\0name", fr: "Ouvert" }, { tenantId, en: "Open", fr: "bad\0name" }]) {
      const invalid = await request(item, {
        method: "PUT", headers: { cookie: ownerCookie, "content-type": "application/json" }, body: JSON.stringify(body),
      });
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ status: "invalid" });
    }
    const list = await request(`${root}?tenantId=${tenantId}`, { headers: { cookie: memberCookie } });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ options: [{ id, en: "Open", fr: "Ouvert" }] });
    const updated = await request(item, {
      method: "PUT",
      headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ tenantId, en: "Closed", fr: "Fermé" }),
    });
    expect(updated.status).toBe(200);
    const read = await request(`${item}?tenantId=${tenantId}`, { headers: { cookie: ownerCookie } });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ option: { id, en: "Closed", fr: "Fermé" } });
    expect((await request(`${item}?tenantId=${tenantId}`, { method: "DELETE", headers: { cookie: ownerCookie } })).status).toBe(200);
    expect((await request(`${item}?tenantId=${tenantId}`, { headers: { cookie: ownerCookie } })).status).toBe(404);
  }, 30000);

  test("old trail option and condition report routes are removed", async () => {
    for (const route of ["/api/trail-statuses", "/api/trail-conditions", "/api/trail-condition-reports"]) {
      expect((await request(route)).status).toBe(404);
    }
  });

  test("trail metadata CRUD enforces read and write permissions over HTTP", async () => {
    if (!db) throw new Error("API test database is not initialized.");
    const root = "/api/trails";
    const query = `?tenantId=${tenantId}`;
    const body = { tenantId, parentId: null, en: "API trail", fr: "Sentier API",
      difficulty: "easy", dogsAllowed: true, bikesAllowed: false, isPublic: false };
    const write = (method: string, value: unknown, cookie = ownerCookie) => ({
      method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(value),
    });
    expect((await request(root + query)).status).toBe(401);
    expect((await request(root + query, { headers: { cookie: outsiderCookie } })).status).toBe(403);
    const empty = await request(root + query, { headers: { cookie: memberCookie } });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ trails: [] });
    const missing = randomUUID();
    expect((await request(`${root}/${missing}${query}`, { headers: { cookie: memberCookie } })).status).toBe(404);
    await db`update roles set trails_read = false where tenant_id = ${tenantId} and name is null`;
    try {
      for (const path of [root + query, `${root}/${missing}${query}`]) {
        const denied = await request(path, { headers: { cookie: memberCookie } });
        expect(denied.status).toBe(403);
        expect(await denied.json()).toEqual({ status: "forbidden" });
      }
    } finally {
      await db`update roles set trails_read = true where tenant_id = ${tenantId} and name is null`;
    }
    expect((await request(root, write("POST", body, memberCookie))).status).toBe(403);
    expect((await request(root, write("POST", { ...body, difficulty: "unknown" }))).status).toBe(400);
    for (const language of ["en", "fr"] as const) {
      const invalid = await request(root, write("POST", { ...body, [language]: "bad\0name" }));
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ status: "invalid" });
    }
    const created = await request(root, write("POST", body));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { trailId } = await created.json() as { trailId: string };
    for (const language of ["en", "fr"] as const) {
      const invalid = await request(`${root}/${trailId}`, write("PUT", { ...body, [language]: "bad\0name" }));
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ status: "invalid" });
    }
    const read = await request(`${root}/${trailId}${query}`, { headers: { cookie: memberCookie } });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ trail: { id: trailId, en: "API trail", isPublic: false } });
    expect((await request(`${root}/${trailId}`, write("PUT", { ...body, en: "Edited" }, memberCookie))).status).toBe(403);
    expect((await request(`${root}/${trailId}`, write("PUT", { ...body, en: "Edited" }))).status).toBe(200);
    expect(await (await request(root + query, { headers: { cookie: memberCookie } })).json())
      .toMatchObject({ trails: expect.arrayContaining([expect.objectContaining({ id: trailId, en: "Edited" })]) });
    expect((await request(`${root}/${trailId}${query}`, { method: "DELETE", headers: { cookie: ownerCookie } })).status).toBe(200);
    expect((await request(`${root}/${trailId}${query}`, { headers: { cookie: memberCookie } })).status).toBe(404);
  }, 30000);

  test("trail condition updates enforce permissions and publish tagged history over HTTP", async () => {
    if (!db) throw new Error("API test database is not initialized.");
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'API trail') returning id`;
    const [trail] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${tenantId}, ${name.id}, 'easy', true, false, false) returning id`;
    const [status] = await db`with name as (
      insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Open') returning id
    ) insert into trail_statuses (tenant_id, name_id) select ${tenantId}, id from name returning id`;
    const [tag] = await db`with name as (
      insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Muddy') returning id
    ) insert into trail_condition_tags (tenant_id, name_id) select ${tenantId}, id from name returning id`;
    const root = "/api/trails/condition-updates";
    const query = `?tenantId=${tenantId}&trailId=${trail.id}`;
    const body = JSON.stringify({ tenantId, trailIds: [trail.id], statusId: status.id, conditionTagOperation: "add", conditionTagIds: [tag.id] });
    const post = (cookie: string) => request(root, {
      method: "POST", headers: { cookie, "content-type": "application/json" }, body,
    });

    expect((await request(root + query)).status).toBe(401);
    expect((await request(root, { headers: { cookie: ownerCookie } })).status).toBe(400);
    expect((await request(root + query, { headers: { cookie: outsiderCookie } })).status).toBe(403);
    expect((await post(memberCookie)).status).toBe(403);
    const created = await post(ownerCookie);
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ status: "success", count: 1 });
    const read = await request(root + query, { headers: { cookie: memberCookie } });
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
    const result = await read.json();
    expect(result.trail.id).toBe(trail.id);
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]).toMatchObject({ statusId: status.id, statusEn: "Open", conditionTags: [{ id: tag.id, en: "Muddy" }] });
    expect(Number.isNaN(Date.parse(result.updates[0].effectiveAt))).toBe(false);
    const duplicate = await request(root, {
      method: "POST", headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ tenantId, trailIds: [trail.id, trail.id], statusId: status.id, conditionTagOperation: "keep", conditionTagIds: [] }),
    });
    expect(duplicate.status).toBe(400);
    const [secondName] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Second API trail') returning id`;
    const [second] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${tenantId}, ${secondName.id}, 'easy', false, false, false) returning id`;
    const bulk = (statusId: string | null) => request(root, {
      method: "POST", headers: { cookie: ownerCookie, "content-type": "application/json" },
      body: JSON.stringify({ tenantId, trailIds: [trail.id, second.id], statusId, conditionTagOperation: "replace", conditionTagIds: [] }),
    });
    expect((await bulk(null)).status).toBe(409);
    expect((await (await request(root + query, { headers: { cookie: memberCookie } })).json()).updates).toHaveLength(1);
    const published = await bulk(status.id);
    expect(published.status).toBe(201);
    expect(await published.json()).toEqual({ status: "success", count: 2 });
    const secondHistory = await request(`${root}?tenantId=${tenantId}&trailId=${second.id}`, { headers: { cookie: memberCookie } });
    expect((await secondHistory.json()).updates).toMatchObject([{ statusId: status.id, conditionTags: [] }]);
  }, 30000);

  test("trail reports support public submissions, controlled reads and staff reliability", async () => {
    if (!db) throw new Error("API test database is not initialized.");
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Report trail') returning id`;
    const [trail] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public, archived_at)
      values (${tenantId}, ${name.id}, 'easy', false, false, false, now()) returning id`;
    const root = "/api/trails/reports";
    const settings = `/api/organizations/${tenantId}/public-permissions/trail-reports`;
    const query = `?tenantId=${tenantId}&trailId=${trail.id}`;
    const json = { "content-type": "application/json" };
    const body = JSON.stringify({ tenantId, trailId: trail.id, text: "Tree down", observedAt: "2026-01-01T10:00:00Z" });
    expect((await request(root + query)).status).toBe(403);
    expect((await request(settings)).status).toBe(401);
    expect((await request(settings, { headers: { cookie: memberCookie } })).status).toBe(403);
    expect(await (await request(settings, { headers: { cookie: ownerCookie } })).json())
      .toEqual({ permissions: { create: true, read: false } });
    const created = await request(root, { method: "POST", headers: { ...json, cookie: outsiderCookie }, body });
    expect(created.status).toBe(201);
    const { id } = await created.json() as { id: string };
    const patch = (cookie: string, unreliable: boolean) => request(`${root}/${id}`, {
      method: "PATCH", headers: { ...json, cookie }, body: JSON.stringify({ tenantId, unreliable }),
    });
    expect((await patch(memberCookie, true)).status).toBe(403);
    expect((await patch(ownerCookie, true)).status).toBe(200);
    expect((await request(settings, {
      method: "PUT", headers: { ...json, cookie: ownerCookie }, body: JSON.stringify({ create: true, read: true }),
    })).status).toBe(200);
    const read = await request(root + query);
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
    const result = await read.json();
    expect(result.reports).toEqual([expect.objectContaining({ id, text: "Tree down", unreliable: true, authorId: null })]);
    const staff = await (await request(root + query, { headers: { cookie: ownerCookie } })).json();
    expect(staff.reports[0].authorId).not.toBeNull();
    expect((await request(root, { method: "POST", headers: json, body: JSON.stringify({
      tenantId, trailId: trail.id, text: "x", observedAt: "2999-01-01T00:00:00Z",
    }) })).status).toBe(400);
  }, 30000);
});
