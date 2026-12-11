import { beforeEach, describe, expect, test } from "vitest";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import { getMocks } from "./helpers/option-action-mocks";

import { updateTrailOption } from "@/app/actions/trails/options";
import { changeTrailOption } from "@/src/services/trails/trail-options";
import * as statuses from "@/app/api/trails/statuses/route";
import * as statusItem from "@/app/api/trails/statuses/[id]/route";
import * as conditions from "@/app/api/trails/condition-tags/route";
import * as conditionItem from "@/app/api/trails/condition-tags/[id]/route";

describe.each([
  { type: "status" as const, collection: statuses, item: statusItem },
  { type: "condition" as const, collection: conditions, item: conditionItem },
])("$type report option route integration", ({ type, collection, item }) => {
  const fixture = optionIntegrationFixture(type);
  const auth = getMocks();
  const url = (suffix = "") => `http://localhost/api/trails/${type === "status" ? "statuses" : "condition-tags"}${suffix}`;
  const context = (id: string) => ({ params: Promise.resolve({ id }) });
  const json = (method: string, value: unknown, suffix = "") => new Request(url(suffix), {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(value),
  });
  const get = (suffix: string) => new Request(url(suffix));
  const data = (en: string, fr: string) => ({ tenantId: fixture.tenantId, en, fr });

  beforeEach(() => {
    auth.getSession.mockResolvedValue({ user: { id: "owner" } });
  });

  test("rejects NUL names for create and update at every boundary without changing data", async () => {
    const created = await collection.POST(json("POST", data("Original", "Original")));
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const before = await fixture.db`select o.id, n.en, n.fr from ${fixture.db(fixture.table)} o
      join multilingual_texts n on n.id = o.name_id where o.id = ${id}`;
    const namesBefore = await fixture.db`select id from multilingual_texts where tenant_id = ${fixture.tenantId}`;
    auth.revalidatePath.mockClear();
    for (const language of ["en", "fr"] as const) {
      const body = { ...data("Open", "Ouvert"), [language]: "bad\0name" };
      for (const optionId of [null, id]) {
        expect(await changeTrailOption("owner", { operation: "save", type, id: optionId, ...body }))
          .toEqual({ status: "invalid" });
        const form = fixture.form("reportOptionSave", optionId ?? undefined);
        form.set(language, "bad\0name");
        expect(await updateTrailOption({ status: "idle" }, form)).toEqual({ status: "invalid" });
      }
      for (const response of [await collection.POST(json("POST", body)), await item.PUT(json("PUT", body), context(id))]) {
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ status: "invalid" });
      }
    }
    expect(auth.revalidatePath).not.toHaveBeenCalled();
    expect(await fixture.db`select id from multilingual_texts where tenant_id = ${fixture.tenantId}`).toHaveLength(namesBefore.length);
    expect(await fixture.db`select o.id, n.en, n.fr from ${fixture.db(fixture.table)} o
      join multilingual_texts n on n.id = o.name_id where o.id = ${id}`).toEqual(before);
    expect((await item.DELETE(new Request(url(`?tenantId=${fixture.tenantId}`), { method: "DELETE" }), context(id))).status).toBe(200);
  });

  test("validates authentication, JSON and IDs at the transport boundary", async () => {
    auth.getSession.mockResolvedValueOnce(null);
    expect((await collection.GET(get(`?tenantId=${fixture.tenantId}`))).status).toBe(401);
    auth.getSession.mockResolvedValueOnce(null);
    expect((await collection.POST(json("POST", data("Open", "Ouvert")))).status).toBe(401);
    auth.getSession.mockResolvedValueOnce(null);
    expect((await item.GET(get(`?tenantId=${fixture.tenantId}`), context(fixture.tenantId))).status).toBe(401);
    auth.getSession.mockResolvedValueOnce(null);
    expect((await item.PUT(json("PUT", data("Open", "Ouvert")), context(fixture.tenantId))).status).toBe(401);
    auth.getSession.mockResolvedValueOnce(null);
    expect((await item.DELETE(new Request(url(`?tenantId=${fixture.tenantId}`), { method: "DELETE" }), context(fixture.tenantId))).status).toBe(401);
    expect((await collection.GET(get("?tenantId=invalid"))).status).toBe(400);
    expect((await item.GET(get(`?tenantId=${fixture.tenantId}`), context("bad"))).status).toBe(400);
    expect((await item.PUT(json("PUT", data("Open", "Ouvert")), context("bad"))).status).toBe(400);
    expect((await item.DELETE(new Request(url("?tenantId=invalid"), { method: "DELETE" }), context(fixture.tenantId))).status).toBe(400);
    expect((await collection.POST(new Request(url(), { method: "POST", body: "bad" }))).status).toBe(415);
    expect((await collection.POST(new Request(url(), {
      method: "POST", headers: { "content-type": "application/json" }, body: "{",
    }))).status).toBe(400);
    expect((await collection.POST(json("POST", { tenantId: fixture.tenantId, en: 2, fr: "" }))).status).toBe(400);
    expect((await item.PUT(new Request(url(), { method: "PUT", body: "bad" }), context(fixture.tenantId))).status).toBe(415);
    expect((await item.PUT(new Request(url(), {
      method: "PUT", headers: { "content-type": "application/json" }, body: "{",
    }), context(fixture.tenantId))).status).toBe(400);
    expect((await item.PUT(json("PUT", { tenantId: fixture.tenantId, en: 2, fr: "" }), context(fixture.tenantId))).status).toBe(400);
    expect((await collection.POST(json("POST", data("", "")))).status).toBe(400);
  });

  test("creates, lists, reads, updates and deletes options with tenant and permission enforcement", async () => {
    auth.getSession.mockResolvedValue({ user: { id: "outsider" } });
    expect((await collection.GET(get(`?tenantId=${fixture.tenantId}`))).status).toBe(403);
    expect((await collection.POST(json("POST", data("Open", "Ouvert")))).status).toBe(403);
    auth.getSession.mockResolvedValue({ user: { id: "member" } });
    expect((await collection.POST(json("POST", data("Open", "Ouvert")))).status).toBe(403);
    auth.getSession.mockResolvedValue({ user: { id: "owner" } });

    const created = await collection.POST(json("POST", data(" Open ", " Ouvert ")));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { id } = await created.json();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    await fixture.db`update roles set ${fixture.db(`${type === "status" ? "trail_statuses" : "trail_condition_tags"}_read`)} = true
      where id = ${fixture.customRoleId}`;
    auth.getSession.mockResolvedValue({ user: { id: "member" } });
    expect(await (await collection.GET(get(`?tenantId=${fixture.tenantId}`))).json())
      .toEqual({ options: [{ id, en: "Open", fr: "Ouvert" }] });
    expect(await (await item.GET(get(`?tenantId=${fixture.tenantId}`), context(id))).json())
      .toEqual({ option: { id, en: "Open", fr: "Ouvert" } });
    expect((await item.PUT(json("PUT", data("Closed", "Fermé")), context(id))).status).toBe(403);
    expect((await item.DELETE(new Request(url(`?tenantId=${fixture.tenantId}`), { method: "DELETE" }), context(id))).status).toBe(403);

    auth.getSession.mockResolvedValue({ user: { id: "owner" } });
    expect((await item.GET(get(`?tenantId=${fixture.otherTenantId}`), context(id))).status).toBe(403);
    expect((await item.PUT(json("PUT", data("Closed", "Fermé")), context(id))).status).toBe(200);
    expect(await (await item.GET(get(`?tenantId=${fixture.tenantId}`), context(id))).json())
      .toEqual({ option: { id, en: "Closed", fr: "Fermé" } });
    expect((await item.DELETE(new Request(url(`?tenantId=${fixture.tenantId}`), { method: "DELETE" }), context(id))).status).toBe(200);
    expect((await item.GET(get(`?tenantId=${fixture.tenantId}`), context(id))).status).toBe(404);
    expect((await item.DELETE(new Request(url(`?tenantId=${fixture.tenantId}`), { method: "DELETE" }), context(id))).status).toBe(409);
  });

  test("cannot delete an option referenced by a report", async () => {
    auth.getSession.mockResolvedValue({ user: { id: "owner" } });
    const created = await collection.POST(json("POST", data("Option", "Option")));
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const db = fixture.db;
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${fixture.tenantId}, 'Trail') returning id`;
    const [trail] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenantId}, ${name.id}, 'easy', true, false, false) returning id`;
    let reportStatusId = id;
    if (type === "condition") {
      const [status] = await db`with name as (insert into multilingual_texts (tenant_id, en)
        values (${fixture.tenantId}, 'Status') returning id)
        insert into trail_statuses (tenant_id, name_id) select ${fixture.tenantId}, id from name returning id`;
      reportStatusId = status.id;
    }
    const [action] = await db`insert into scheduled_actions (tenant_id, trail_id, effective_at)
      values (${fixture.tenantId}, ${trail.id}, now()) returning id`;
    const [report] = await db`insert into trail_condition_updates (tenant_id, trail_id, action_id, status_id, effective_at)
      values (${fixture.tenantId}, ${trail.id}, ${action.id}, ${reportStatusId}, now()) returning id`;
    if (type === "condition") {
      await db`insert into trail_condition_update_tags (tenant_id, condition_update_id, condition_tag_id)
        values (${fixture.tenantId}, ${report.id}, ${id})`;
    }
    const result = await item.DELETE(new Request(url(`?tenantId=${fixture.tenantId}`), { method: "DELETE" }), context(id));
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({ status: "conflict" });
  });
});
