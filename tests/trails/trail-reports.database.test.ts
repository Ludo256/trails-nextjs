import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, test } from "vitest";
import { optionDatabaseFixture } from "./helpers/trail-options.database";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail report database policies", () => {
  const fixture = optionDatabaseFixture("trail_statuses");
  let trailId: string;

  beforeAll(async () => {
    const [name] = await fixture.db`insert into multilingual_texts (tenant_id, en)
      values (${fixture.tenant}, 'Trail') returning id`;
    const [trail] = await fixture.db`insert into trails
      (tenant_id, name_id, difficulty, dogs_allowed, bikes_allowed, is_public)
      values (${fixture.tenant}, ${name.id}, 'easy', false, false, false) returning id`;
    trailId = trail.id;
  });

  test("public creation is independent of reading and cannot forge author or future time", async () => {
    const id = randomUUID();
    await fixture.asActor("", (tx) => tx`insert into trail_reports (id, tenant_id, trail_id, text, observed_at)
      values (${id}, ${fixture.tenant}, ${trailId}, 'Water', now())`);
    expect(await fixture.asActor("", (tx) => tx`select id from trail_reports where id = ${id}`)).toHaveLength(0);
    await expect(fixture.asActor("", (tx) => tx`insert into trail_reports (tenant_id, trail_id, text, observed_at, author_id)
      values (${fixture.tenant}, ${trailId}, 'Water', now(), 'owner')`)).rejects.toMatchObject({ code: "42501" });
    await expect(fixture.asActor("", (tx) => tx`insert into trail_reports (tenant_id, trail_id, text, observed_at)
      values (${fixture.tenant}, ${trailId}, 'Water', now() + interval '1 day')`)).rejects.toMatchObject({ code: "23514" });
    await expect(fixture.asActor("", (tx) => tx`insert into trail_reports (tenant_id, trail_id, text, observed_at)
      values (${fixture.tenant}, ${trailId}, E'\\t\\n', now())`)).rejects.toMatchObject({ code: "23514" });
    expect(await fixture.asActor("", (tx) => tx`delete from trail_reports where id = ${id} returning id`)).toHaveLength(0);
  });

  test("a staff role may mark reliability without separately holding read access", async () => {
    const id = randomUUID();
    await fixture.asActor("", (tx) => tx`insert into trail_reports (id, tenant_id, trail_id, text, observed_at)
      values (${id}, ${fixture.tenant}, ${trailId}, 'Snow', now())`);
    await fixture.db`update roles set trail_reports_mark_unreliable = true where id = ${fixture.customRole}`;
    expect(await fixture.asActor("member", (tx) => tx`select id from trail_reports where id = ${id}`)).toHaveLength(0);
    const [marked] = await fixture.asActor("member", (tx) =>
      tx`select set_trail_report_reliability(${fixture.tenant}::uuid, ${id}::uuid, true) as changed`);
    expect(marked.changed).toBe(true);
    const [stored] = await fixture.db`select unreliable from trail_reports where id = ${id}`;
    expect(stored.unreliable).toBe(true);
    const [outsider] = await fixture.asActor("outsider", (tx) =>
      tx`select set_trail_report_reliability(${fixture.tenant}::uuid, ${id}::uuid, false) as changed`);
    expect(outsider.changed).toBe(false);
  });
});
