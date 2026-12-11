import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isForeignKeyViolation } from "@/src/lib/database-errors";
import { isLocale, type Locale } from "@/src/lib/translations";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReportOptionActionState = {
  status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "error";
  id?: string;
};

export type ReportOptionType = "status" | "condition";
export type ReportOptionLabel = { id: string; en: string | null; fr: string | null };

export async function getReportOptions(
  actorId: string,
  tenantId: string,
  type: ReportOptionType,
  id?: string,
): Promise<{ status: "invalid" } | { status: "forbidden" } | { status: "success"; options: ReportOptionLabel[] }> {
  if (!uuidPattern.test(tenantId) || (id !== undefined && !uuidPattern.test(id))) return { status: "invalid" };

  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${tenantId}, true)`);
    const [membership] = await tx.execute(sql`
      select 1 from organization_memberships where tenant_id = ${tenantId} and user_id = ${actorId}`);
    if (!membership) return { status: "forbidden" };
    const table = type === "status" ? "trail_statuses" : "trail_conditions";
    const options = await tx.execute<ReportOptionLabel>(sql`
      select o.id, n.en, n.fr from ${sql.identifier(table)} o
      join multilingual_texts n on n.tenant_id = o.tenant_id and n.id = o.name_id
      where o.tenant_id = ${tenantId} and (${id ?? null}::uuid is null or o.id = ${id ?? null}::uuid)
      order by lower(coalesce(n.en, n.fr)), o.id`);
    return { status: "success", options: [...options] };
  });
}

type ReportOptionChange =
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

export async function changeReportOption(
  actorId: string,
  change: ReportOptionChange,
): Promise<ReportOptionActionState> {
  if (!uuidPattern.test(change.tenantId) ||
      (change.operation === "save" && change.id !== null && !uuidPattern.test(change.id)) ||
      (change.operation === "delete" && !uuidPattern.test(change.id))) {
    return { status: "invalid" };
  }
  if (change.operation === "save" &&
      (change.en.trim().length > 120 || change.fr.trim().length > 120)) {
    return { status: "invalid" };
  }

  try {
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${change.tenantId}, true)`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
      const permission = `${change.type === "status" ? "trail_statuses" : "trail_conditions"}_${change.operation === "delete" ? "delete" : change.id ? "update" : "create"}`;
      const [actor] = await tx.execute<{ allowed: boolean; target_languages: string[] }>(sql`
        select organization_can(o.id, ${permission}) as allowed, o.target_languages from organizations o
        join organization_memberships m on m.tenant_id = o.id and m.user_id = ${actorId}
        where o.id = ${change.tenantId}`);
      if (!actor?.allowed) return { status: "forbidden" };
      if (!actor.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");

      const table = change.type === "status" ? "trail_statuses" : "trail_conditions";
      if (change.operation === "delete") {
        const [option] = await tx.execute<{ name_id: string }>(
          sql`delete from ${sql.identifier(table)}
            where tenant_id = ${change.tenantId} and id = ${change.id}
            returning name_id`,
        );
        if (!option) return { status: "conflict" };
        const removedName = await tx.execute(sql`delete from multilingual_texts
          where tenant_id = ${change.tenantId} and id = ${option.name_id} returning id`);
        if (removedName.length === 0) throw new Error("Report option name could not be removed.");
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
        const [name] = await tx.execute<{ id: string }>(sql`
          insert into multilingual_texts (tenant_id, en, fr)
          values (${change.tenantId}, ${names.en || null}, ${names.fr || null}) returning id`);
        if (!name) throw new Error("Report option name could not be created.");
        const [created] = await tx.execute<{ id: string }>(sql`
          insert into ${sql.identifier(table)} (tenant_id, name_id)
          values (${change.tenantId}, ${name.id}) returning id`);
        if (!created) throw new Error("Report option could not be created.");
        return { status: "success", id: created.id };
      }
      return { status: "success" };
    });
  } catch (error) {
    if (change.operation === "delete" && isForeignKeyViolation(error)) return { status: "conflict" };
    throw error;
  }
}
