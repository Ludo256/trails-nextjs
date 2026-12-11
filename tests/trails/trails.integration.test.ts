import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { getMocks } from "./helpers/option-action-mocks";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import { updateTrail } from "@/app/actions/trails/trails";
import * as collection from "@/app/api/trails/route";
import * as item from "@/app/api/trails/[id]/route";
import { changeTrail, getTrails } from "@/src/services/trails/trails";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail metadata", () => {
  const fixture = optionIntegrationFixture("status");
  const mocks = getMocks();
  const input = () => ({
    kind: "save" as const, tenantId: fixture.tenantId, id: null, parentId: null,
    en: " Trail ", fr: " Sentier ", difficulty: "easy", dogsAllowed: true,
    bikesAllowed: false, isPublic: true,
  });
  const form = (id = "", parentId = "") => {
    const data = new FormData();
    for (const [key, value] of Object.entries({
      kind: "save", tenantId: fixture.tenantId, id, parentId, en: " Trail ", fr: " Sentier ",
      difficulty: "easy", dogsAllowed: "yes", bikesAllowed: "no", isPublic: "yes",
    })) data.set(key, value);
    return data;
  };
  const create = async (parentId: string | null = null) => {
    const result = await changeTrail("owner", { ...input(), parentId });
    expect(result.status).toBe("success");
    if (!result.trailId) throw new Error("Missing trail ID");
    return result.trailId;
  };

  test("rejects NUL in either name for create and update across service, action and routes", async () => {
    const id = await create();
    const before = await fixture.db`select t.id, n.en, n.fr from trails t join multilingual_texts n on n.id = t.name_id where t.id = ${id}`;
    const namesBefore = await fixture.db`select id from multilingual_texts where tenant_id = ${fixture.tenantId}`;
    const url = "http://localhost/api/trails";
    const request = (method: string, value: unknown) => new Request(url, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(value),
    });
    const ctx = { params: Promise.resolve({ id }) };
    mocks.getSession.mockResolvedValue({ user: { id: "owner" } });
    mocks.revalidatePath.mockClear();
    for (const language of ["en", "fr"] as const) {
      const bad = { ...input(), [language]: "bad\0name" };
      expect(await changeTrail("owner", bad)).toEqual({ status: "invalid" });
      expect(await changeTrail("owner", { ...bad, id })).toEqual({ status: "invalid" });
      const createForm = form();
      createForm.set(language, "bad\0name");
      expect(await updateTrail({ status: "idle" }, createForm)).toEqual({ status: "invalid" });
      const updateForm = form(id);
      updateForm.set(language, "bad\0name");
      expect(await updateTrail({ status: "idle" }, updateForm)).toEqual({ status: "invalid" });
      for (const response of [await collection.POST(request("POST", bad)), await item.PUT(request("PUT", bad), ctx)]) {
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ status: "invalid" });
      }
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(await fixture.db`select id from multilingual_texts where tenant_id = ${fixture.tenantId}`).toHaveLength(namesBefore.length);
    expect(await fixture.db`select t.id, n.en, n.fr from trails t join multilingual_texts n on n.id = t.name_id where t.id = ${id}`).toEqual(before);
  });

  test("distinguishes unauthorized trail reads from an empty collection or missing item", async () => {
    const url = "http://localhost/api/trails";
    const query = `?tenantId=${fixture.otherTenantId}`;
    const missing = randomUUID();
    const ctx = { params: Promise.resolve({ id: missing }) };
    const [role] = await fixture.db`insert into roles (tenant_id, name) values (${fixture.otherTenantId}, 'owner') returning id`;
    await fixture.db`insert into user_roles (tenant_id, user_id, role_id) values (${fixture.otherTenantId}, 'outsider', ${role.id})`;
    mocks.getSession.mockResolvedValue({ user: { id: "outsider" } });
    const empty = await collection.GET(new Request(url + query));
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ trails: [] });
    const absent = await item.GET(new Request(url + query), ctx);
    expect(absent.status).toBe(404);
    expect(await absent.json()).toEqual({ status: "notFound" });

    for (const actor of ["member", "owner"]) {
      mocks.getSession.mockResolvedValue({ user: { id: actor } });
      for (const response of [await collection.GET(new Request(url + query)), await item.GET(new Request(url + query), ctx)]) {
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ status: "forbidden" });
      }
    }
    await fixture.db`update roles set trails_read = false, trails_create = false, trails_update = false, trails_delete = false
      where id = ${fixture.customRoleId}`;
    mocks.getSession.mockResolvedValue({ user: { id: "member" } });
    const memberQuery = `?tenantId=${fixture.tenantId}`;
    for (const response of [await collection.GET(new Request(url + memberQuery)), await item.GET(new Request(url + memberQuery), ctx)]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ status: "forbidden" });
    }
  });

  test("action validates form, creates and edits translated trail metadata", async () => {
    const malformed = form();
    malformed.set("dogsAllowed", "maybe");
    expect(await updateTrail({ status: "idle" }, malformed)).toEqual({ status: "invalid" });
    const missingTranslation = form();
    missingTranslation.set("fr", " ");
    const before = await fixture.db`select id from multilingual_texts where tenant_id = ${fixture.tenantId}`;
    expect(await updateTrail({ status: "idle" }, missingTranslation)).toEqual({ status: "invalid" });
    expect(await fixture.db`select id from multilingual_texts where tenant_id = ${fixture.tenantId}`).toHaveLength(before.length);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();

    const result = await updateTrail({ status: "idle" }, form());
    expect(result.status).toBe("success");
    if (!result.trailId) throw new Error("Missing trail ID");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
    const edit = form(result.trailId);
    edit.set("en", " Updated ");
    edit.set("difficulty", "hard");
    edit.set("isPublic", "no");
    expect(await updateTrail({ status: "idle" }, edit)).toEqual({ status: "success" });
    const rows = await getTrails("owner", fixture.tenantId);
    expect(rows.status).toBe("success");
    if (rows.status !== "success") throw new Error("Trail lookup failed");
    expect(rows.trails).toContainEqual(expect.objectContaining({
      id: result.trailId, en: "Updated", fr: "Sentier", difficulty: "hard", isPublic: false,
    }));
    await fixture.db`update organizations set target_languages = ARRAY['en'] where id = ${fixture.tenantId}`;
    try {
      expect((await changeTrail("owner", { ...input(), fr: "" })).status).toBe("success");
    } finally {
      await fixture.db`update organizations set target_languages = ARRAY['en', 'fr'] where id = ${fixture.tenantId}`;
    }
  });

  test("enforces read and individual write permissions and tenant boundaries", async () => {
    const id = await create();
    expect(await getTrails("outsider", fixture.tenantId)).toEqual({ status: "forbidden" });
    expect(await getTrails("member", fixture.tenantId)).toEqual({ status: "forbidden" });
    expect(await changeTrail("member", input())).toEqual({ status: "forbidden" });
    await fixture.db`update roles set trails_read = true where id = ${fixture.customRoleId}`;
    expect((await getTrails("member", fixture.tenantId)).status).toBe("success");
    expect(await changeTrail("member", { ...input(), id })).toEqual({ status: "forbidden" });
    await fixture.db`update roles set trails_read = false, trails_create = true where id = ${fixture.customRoleId}`;
    expect((await getTrails("member", fixture.tenantId)).status).toBe("success");
    expect((await changeTrail("member", input())).status).toBe("success");
    expect(await changeTrail("member", { kind: "archive", tenantId: fixture.tenantId, id })).toEqual({ status: "forbidden" });
    await fixture.db`update roles set trails_create = false, trails_update = true where id = ${fixture.customRoleId}`;
    expect(await changeTrail("member", { ...input(), id })).toEqual({ status: "success" });
    expect(await changeTrail("member", input())).toEqual({ status: "forbidden" });
    await fixture.db`update roles set trails_update = false, trails_delete = true where id = ${fixture.customRoleId}`;
    expect(await changeTrail("member", { kind: "archive", tenantId: fixture.tenantId, id })).toEqual({ status: "success" });
    expect(await changeTrail("owner", { ...input(), tenantId: fixture.otherTenantId })).toEqual({ status: "forbidden" });
  });

  test("validates identifiers and names, prevents cycles and archives the entire subtree", async () => {
    expect(await changeTrail("owner", { ...input(), tenantId: "bad" })).toEqual({ status: "invalid" });
    expect(await changeTrail("owner", { ...input(), difficulty: "invalid" })).toEqual({ status: "invalid" });
    expect(await changeTrail("owner", { ...input(), en: "x".repeat(121) })).toEqual({ status: "invalid" });
    const root = await create();
    const child = await create(root);
    const grandchild = await create(child);
    const other = await create();
    expect(await changeTrail("owner", { ...input(), id: root, parentId: grandchild })).toEqual({ status: "conflict" });
    expect(await changeTrail("owner", { ...input(), id: root, parentId: root })).toEqual({ status: "conflict" });
    expect(await changeTrail("owner", { ...input(), id: child, parentId: other })).toEqual({ status: "success" });
    expect(await changeTrail("owner", { ...input(), id: child, parentId: root })).toEqual({ status: "success" });
    const [foreignName] = await fixture.db`insert into multilingual_texts (tenant_id, en) values (${fixture.otherTenantId}, 'Foreign') returning id`;
    const [foreign] = await fixture.db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.otherTenantId}, ${foreignName.id}, 'easy', false, false, false) returning id`;
    expect(await changeTrail("owner", { ...input(), parentId: foreign.id })).toEqual({ status: "conflict" });
    expect(await changeTrail("owner", { ...input(), id: foreign.id })).toEqual({ status: "conflict" });
    const archive = form(root);
    archive.set("kind", "archive");
    expect(await updateTrail({ status: "idle" }, archive)).toEqual({ status: "success" });
    const archived = await fixture.db`select id from trails where id in ${fixture.db([root, child, grandchild])} and archived_at is not null`;
    expect(archived).toHaveLength(3);
    expect(await changeTrail("owner", { ...input(), id: child })).toEqual({ status: "conflict" });
    expect(await changeTrail("owner", { ...input(), parentId: child })).toEqual({ status: "conflict" });
    expect(await changeTrail("owner", { kind: "archive", tenantId: fixture.tenantId, id: root })).toEqual({ status: "conflict" });
    const visible = await getTrails("owner", fixture.tenantId);
    if (visible.status !== "success") throw new Error("Trail lookup failed");
    expect(visible.trails.map((trail) => trail.id)).toContain(other);
    expect(visible.trails.map((trail) => trail.id)).not.toContain(grandchild);
  });

  test("route handlers enforce authentication, validation, permissions and CRUD contracts", async () => {
    const url = "http://localhost/api/trails";
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const query = `?tenantId=${fixture.tenantId}`;
    const request = (method: string, value: unknown) => new Request(url, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(value),
    });
    mocks.getSession.mockResolvedValue(null);
    expect((await collection.GET(new Request(url + query))).status).toBe(401);
    expect((await item.DELETE(new Request(url + query, { method: "DELETE" }), ctx(randomUUID()))).status).toBe(401);
    mocks.getSession.mockResolvedValue({ user: { id: "owner" } });
    expect((await collection.GET(new Request(url + "?tenantId=bad"))).status).toBe(400);
    expect((await collection.POST(new Request(url, { method: "POST", body: "bad" }))).status).toBe(415);
    expect((await collection.POST(new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{" }))).status).toBe(400);
    const body = { ...input() };
    const created = await collection.POST(request("POST", body));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { trailId } = await created.json();
    expect((await item.GET(new Request(url + query), ctx(trailId))).status).toBe(200);
    expect((await item.PUT(request("PUT", { ...body, en: "Edited" }), ctx(trailId))).status).toBe(200);
    mocks.getSession.mockResolvedValue({ user: { id: "outsider" } });
    expect((await collection.GET(new Request(url + query))).status).toBe(403);
    expect((await item.GET(new Request(url + query), ctx(trailId))).status).toBe(403);
    expect((await item.DELETE(new Request(url + query, { method: "DELETE" }), ctx(trailId))).status).toBe(403);
    mocks.getSession.mockResolvedValue({ user: { id: "owner" } });
    expect((await item.DELETE(new Request(url + query, { method: "DELETE" }), ctx(trailId))).status).toBe(200);
    expect((await item.GET(new Request(url + query), ctx(trailId))).status).toBe(404);
    expect((await item.DELETE(new Request(url + query, { method: "DELETE" }), ctx(trailId))).status).toBe(409);
  });
});
