import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { beforeAll, describe, expect, test } from "vitest";
import { getMocks } from "./helpers/option-action-mocks";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("condition application integration", () => {
  const mocks = getMocks();
  const fixture = optionIntegrationFixture("condition");
  const { table, tenantId, otherTenantId, customRoleId, form, submit } = fixture;
  let db: ReturnType<typeof postgres>;
  beforeAll(() => { db = fixture.db; });

  test("owner creates, edits and deletes an option and its multilingual name", async () => {
    expect(await submit(form("reportOptionSave"))).toEqual({ status: "success" });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
    const [created] = await db`select o.id, o.name_id, t.en, t.fr from ${db(table)} o
      join multilingual_texts t on t.id = o.name_id where o.tenant_id = ${tenantId}`;
    expect(created).toMatchObject({ en: "Open", fr: "Ouvert" });

    const edit = form("reportOptionSave", created.id);
    edit.set("en", " Closed ");
    edit.set("fr", " Fermé ");
    expect(await submit(edit)).toEqual({ status: "success" });
    const [name] = await db`select en, fr from multilingual_texts where id = ${created.name_id}`;
    expect(name).toMatchObject({ en: "Closed", fr: "Fermé" });

    expect(await submit(form("reportOptionDelete", created.id))).toEqual({ status: "success" });
    expect(await db`select id from ${db(table)} where id = ${created.id}`).toHaveLength(0);
    expect(await db`select id from multilingual_texts where id = ${created.name_id}`).toHaveLength(0);
  });

  test("requires target-language translations and does not create orphan names", async () => {
    const data = form("reportOptionSave");
    data.set("fr", "   ");
    const before = await db`select id from multilingual_texts where tenant_id = ${tenantId}`;
    expect(await submit(data)).toEqual({ status: "invalid" });
    expect(await db`select id from multilingual_texts where tenant_id = ${tenantId}`).toHaveLength(before.length);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("accepts an omitted optional translation", async () => {
    await db`update organizations set target_languages = ARRAY['en'] where id = ${tenantId}`;
    try {
      const data = form("reportOptionSave");
      data.set("fr", " ");
      expect(await submit(data)).toEqual({ status: "success" });
      const [created] = await db`select o.id, t.fr from ${db(table)} o
        join multilingual_texts t on t.id = o.name_id where o.tenant_id = ${tenantId}`;
      expect(created.fr).toBeNull();
      expect(await submit(form("reportOptionDelete", created.id))).toEqual({ status: "success" });
    } finally {
      await db`update organizations set target_languages = ARRAY['en', 'fr'] where id = ${tenantId}`;
    }
  });

  test("cannot edit or delete another tenant's option", async () => {
    const [name] = await db`insert into multilingual_texts (tenant_id, en) values (${otherTenantId}, 'Other') returning id`;
    const [foreign] = await db`insert into ${db(table)} (tenant_id, name_id) values (${otherTenantId}, ${name.id}) returning id`;
    expect(await submit(form("reportOptionSave", foreign.id))).toEqual({ status: "conflict" });
    expect(await submit(form("reportOptionDelete", foreign.id))).toEqual({ status: "conflict" });
    expect(await db`select en from multilingual_texts where id = ${name.id}`).toMatchObject([{ en: "Other" }]);
    expect(await db`select id from ${db(table)} where id = ${foreign.id}`).toHaveLength(1);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("enforces membership and per-operation permissions", async () => {
    mocks.requireSession.mockResolvedValue({ user: { id: "outsider" } });
    expect(await submit(form("reportOptionSave"))).toEqual({ status: "forbidden" });
    mocks.requireSession.mockResolvedValue({ user: { id: "member" } });
    expect(await submit(form("reportOptionSave"))).toEqual({ status: "forbidden" });
    await db`update roles set ${db(`${table}_create`)} = true where id = ${customRoleId}`;
    expect(await submit(form("reportOptionSave"))).toEqual({ status: "success" });
    const [created] = await db`select id from ${db(table)} where tenant_id = ${tenantId}`;
    expect(await submit(form("reportOptionSave", created.id))).toEqual({ status: "forbidden" });
    expect(await submit(form("reportOptionDelete", created.id))).toEqual({ status: "forbidden" });
    await db`update roles set ${db(`${table}_update`)} = true, ${db(`${table}_delete`)} = true where id = ${customRoleId}`;
    expect(await submit(form("reportOptionSave", created.id))).toEqual({ status: "success" });
    expect(await submit(form("reportOptionDelete", created.id))).toEqual({ status: "success" });
  });

  test("returns conflict for missing or referenced options without deleting their names", async () => {
    expect(await submit(form("reportOptionDelete", randomUUID()))).toEqual({ status: "conflict" });
    expect(await submit(form("reportOptionSave"))).toEqual({ status: "success" });
    const [option] = await db`select id, name_id from ${db(table)} where tenant_id = ${tenantId}`;
    const [trailName] = await db`insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Trail') returning id`;
    const [trail] = await db`insert into trails (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${tenantId}, ${trailName.id}, 'easy', true, false, false) returning id`;
    const [status] = await db`with name as (insert into multilingual_texts (tenant_id, en) values (${tenantId}, 'Status') returning id)
      insert into trail_statuses (tenant_id, name_id) select ${tenantId}, id from name returning id`;
    const [action] = await db`insert into scheduled_actions (tenant_id, trail_id, effective_at)
      values (${tenantId}, ${trail.id}, now()) returning id`;
    const [report] = await db`insert into trail_condition_updates (tenant_id, trail_id, action_id, status_id, effective_at)
      values (${tenantId}, ${trail.id}, ${action.id}, ${status.id}, now()) returning id`;
    await db`insert into trail_condition_update_tags (tenant_id, condition_update_id, condition_tag_id)
      values (${tenantId}, ${report.id}, ${option.id})`;
    mocks.revalidatePath.mockClear();
    expect(await submit(form("reportOptionDelete", option.id))).toEqual({ status: "conflict" });
    await db`delete from trail_condition_updates where id = ${report.id}`;
    await db`insert into scheduled_action_tags (tenant_id, action_id, condition_tag_id, operation)
      values (${tenantId}, ${action.id}, ${option.id}, 'add')`;
    expect(await submit(form("reportOptionDelete", option.id))).toEqual({ status: "conflict" });
    expect(await db`select id from ${db(table)} where id = ${option.id}`).toHaveLength(1);
    expect(await db`select id from multilingual_texts where id = ${option.name_id}`).toHaveLength(1);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
