import { beforeAll, describe, expect, test } from "vitest";
import { optionIntegrationFixture } from "./helpers/trail-options.integration";
import { getOrganizationView } from "@/src/services/organizations";

describe.skipIf(!process.env.TEST_DATABASE_URL && !process.env.CI)("trail option summary", () => {
  const fixture = optionIntegrationFixture("condition");

  beforeAll(async () => {
    await fixture.db`update roles set trail_condition_tags_read = true where id = ${fixture.customRoleId}`;
    await fixture.db`with names as (
      insert into multilingual_texts (tenant_id, en, fr)
      select ${fixture.tenantId}::uuid, 'Tag ' || lpad(n::text, 2, '0'),
        case when n = 27 then null else 'Etiquette ' || n::text end
      from generate_series(1, 27) n returning id
    ) insert into trail_condition_tags (tenant_id, name_id)
      select ${fixture.tenantId}::uuid, id from names`;
  });

  test("preserves counts, pagination, search, and missing-translation filtering", async () => {
    const selection = { type: "condition" as const, query: "", missingTranslations: false, page: 2 };
    const selected = (await getOrganizationView("member", fixture.tenantId, selection)).selected;
    expect(selected?.trailOptionCounts).toEqual({ status: 0, condition: 27 });
    expect(selected?.trailOptionTotal).toBe(27);
    expect(selected?.trailOptionPageCount).toBe(2);
    expect(selected?.trailOptions.map((option) => option.en)).toEqual(["Tag 26", "Tag 27"]);

    const filtered = (await getOrganizationView("member", fixture.tenantId, {
      ...selection, query: "tag 27", missingTranslations: true, page: 1,
    })).selected;
    expect(filtered?.trailOptionTotal).toBe(1);
    expect(filtered?.trailOptions).toMatchObject([{ en: "Tag 27", fr: null }]);
  });
});
