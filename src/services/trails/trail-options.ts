import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isForeignKeyViolation } from "@/src/lib/database-errors";
import { isLocale, type Locale } from "@/src/lib/translations";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TrailOptionActionState = {
  status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "error";
  id?: string;
};

export type TrailOptionType = "status" | "condition";
export type TrailOptionLabel = { id: string; en: string | null; fr: string | null };
export type TrailOption = TrailOptionLabel & { type: TrailOptionType };
export type TrailOptionSelection = {
  type: TrailOptionType;
  query: string;
  missingTranslations: boolean;
  page: number;
};

export async function getTrailOptionSummary(
  tx: Pick<ReturnType<typeof getDb>, "execute">,
  tenantId: string,
  languages: Locale[],
  selection?: TrailOptionSelection,
) {
  const [statusCounts] = await tx.execute<{ count: number }>(
    sql`select count(*)::int as count from trail_statuses where tenant_id = ${tenantId}`,
  );
  const [conditionCounts] = await tx.execute<{ count: number }>(
    sql`select count(*)::int as count from trail_condition_tags where tenant_id = ${tenantId}`,
  );
  if (!statusCounts || !conditionCounts) throw new Error("Trail option counts could not be loaded.");
  let trailOptions: TrailOption[] = [];
  const trailOptionPageSize = 25;
  let trailOptionTotal = 0;
  let trailOptionPageCount = 1;
  if (selection) {
    const { type, query, missingTranslations, page } = selection;
    const table = type === "status" ? "trail_statuses" : "trail_condition_tags";
    const missingLanguageConditions = languages.map((language) =>
      sql`(n.${sql.identifier(language)} IS NULL OR btrim(n.${sql.identifier(language)}) = '')`,
    );
    const missingCondition = sql.join(missingLanguageConditions, sql` OR `);
    const missingFilter = missingTranslations ? sql`(${missingCondition})` : sql`true`;
    const normalizedQuery = query.trim();
    const queryFilter = normalizedQuery
      ? sql`(position(lower(${normalizedQuery}) in lower(coalesce(n.en, ''))) > 0
        OR position(lower(${normalizedQuery}) in lower(coalesce(n.fr, ''))) > 0)`
      : sql`true`;
    const [total] = await tx.execute<{ count: number }>(sql`
      select count(*)::int as count from ${sql.identifier(table)} o
      join multilingual_texts n on n.tenant_id = o.tenant_id and n.id = o.name_id
      where o.tenant_id = ${tenantId} and ${queryFilter} and ${missingFilter}`);
    if (!total) throw new Error("Filtered trail option count could not be loaded.");
    trailOptionTotal = total.count;
    trailOptionPageCount = Math.max(1, Math.ceil(trailOptionTotal / trailOptionPageSize));
    const safePage = Math.min(page, trailOptionPageCount);
    const options = await tx.execute<TrailOptionLabel>(sql`
      select o.id, n.en, n.fr from ${sql.identifier(table)} o
      join multilingual_texts n on n.tenant_id = o.tenant_id and n.id = o.name_id
      where o.tenant_id = ${tenantId} and ${queryFilter} and ${missingFilter}
      order by lower(coalesce(n.en, n.fr)), o.id
      limit ${trailOptionPageSize} offset ${(safePage - 1) * trailOptionPageSize}`);
    trailOptions = options.map((option) => ({ ...option, type }));
  }
  return {
    trailOptions,
    trailOptionPageSize,
    trailOptionCounts: { status: statusCounts.count, condition: conditionCounts.count },
    trailOptionTotal,
    trailOptionPageCount,
  };
}

export async function getTrailOptions(
  actorId: string,
  tenantId: string,
  type: TrailOptionType,
  id?: string,
): Promise<{ status: "invalid" } | { status: "forbidden" } | { status: "success"; options: TrailOptionLabel[] }> {
  if (!uuidPattern.test(tenantId) || (id !== undefined && !uuidPattern.test(id))) return { status: "invalid" };

  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${tenantId}, true)`);
    const [membership] = await tx.execute(sql`
      select 1 from organization_memberships where tenant_id = ${tenantId} and user_id = ${actorId}`);
    if (!membership) return { status: "forbidden" };
    const permission = `${type === "status" ? "trail_statuses" : "trail_condition_tags"}_read`;
    const [access] = await tx.execute<{ allowed: boolean }>(
      sql`select organization_can(${tenantId}::uuid, ${permission}) as allowed`,
    );
    if (!access?.allowed) return { status: "forbidden" };
    const table = type === "status" ? "trail_statuses" : "trail_condition_tags";
    const options = await tx.execute<TrailOptionLabel>(sql`
      select o.id, n.en, n.fr from ${sql.identifier(table)} o
      join multilingual_texts n on n.tenant_id = o.tenant_id and n.id = o.name_id
      where o.tenant_id = ${tenantId} and (${id ?? null}::uuid is null or o.id = ${id ?? null}::uuid)
      order by lower(coalesce(n.en, n.fr)), o.id`);
    return { status: "success", options: [...options] };
  });
}

type TrailOptionChange =
  | {
      operation: "save";
      tenantId: string;
      type: "status" | "condition";
      id: string | null;
      en: string;
      fr: string;
    }
  | {
      operation: "delete";
      tenantId: string;
      type: "status" | "condition";
      id: string;
    };

export async function changeTrailOption(
  actorId: string,
  change: TrailOptionChange,
): Promise<TrailOptionActionState> {
  if (!uuidPattern.test(change.tenantId) ||
      (change.operation === "save" && change.id !== null && !uuidPattern.test(change.id)) ||
      (change.operation === "delete" && !uuidPattern.test(change.id))) {
    return { status: "invalid" };
  }
  if (change.operation === "save" &&
      (change.en.trim().length > 120 || change.fr.trim().length > 120 ||
       change.en.includes("\0") || change.fr.includes("\0"))) {
    return { status: "invalid" };
  }

  try {
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${change.tenantId}, true)`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
      const permission = `${change.type === "status" ? "trail_statuses" : "trail_condition_tags"}_${change.operation === "delete" ? "delete" : change.id ? "update" : "create"}`;
      const [actor] = await tx.execute<{ allowed: boolean; target_languages: string[] }>(sql`
        select organization_can(o.id, ${permission}) as allowed, o.target_languages from organizations o
        join organization_memberships m on m.tenant_id = o.id and m.user_id = ${actorId}
        where o.id = ${change.tenantId}`);
      if (!actor?.allowed) return { status: "forbidden" };
      if (!actor.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");

      const table = change.type === "status" ? "trail_statuses" : "trail_condition_tags";
      if (change.operation === "delete") {
        const [option] = await tx.execute<{ name_id: string }>(
          sql`delete from ${sql.identifier(table)}
            where tenant_id = ${change.tenantId} and id = ${change.id}
            returning name_id`,
        );
        if (!option) return { status: "conflict" };
        await tx.execute(sql`delete from multilingual_texts
          where tenant_id = ${change.tenantId} and id = ${option.name_id}`);
        return { status: "success" };
      }

      const names: Record<Locale, string> = { en: change.en.trim(), fr: change.fr.trim() };
      if (actor.target_languages.some((language) => !names[language])) return { status: "invalid" };
      if (change.id) {
        const [option] = await tx.execute<{ name_id: string }>(sql`
          select name_id from ${sql.identifier(table)}
          where tenant_id = ${change.tenantId} and id = ${change.id}`);
        if (!option) return { status: "conflict" };
        await tx.execute(sql`update multilingual_texts set en = ${names.en || null}, fr = ${names.fr || null}
          where tenant_id = ${change.tenantId} and id = ${option.name_id}`);
      } else {
        const nameId = randomUUID();
        await tx.execute(sql`
          insert into multilingual_texts (id, tenant_id, en, fr)
          values (${nameId}, ${change.tenantId}, ${names.en || null}, ${names.fr || null})`);
        const [created] = await tx.execute<{ id: string }>(sql`
          insert into ${sql.identifier(table)} (tenant_id, name_id)
          values (${change.tenantId}, ${nameId}) returning id`);
        if (!created) throw new Error("Trail option could not be created.");
        return { status: "success", id: created.id };
      }
      return { status: "success" };
    });
  } catch (error) {
    if (change.operation === "delete" && isForeignKeyViolation(error)) return { status: "conflict" };
    throw error;
  }
}
