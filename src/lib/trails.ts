import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import type { TrailDifficulty } from "@/src/db/schema/trails";
import { isLocale, type Locale } from "./translations";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const difficulties: readonly string[] = ["easy", "moderate", "hard", "very_hard", "extreme"];

export type Trail = {
  id: string;
  parentId: string | null;
  en: string | null;
  fr: string | null;
  difficulty: TrailDifficulty;
  dogsAllowed: boolean;
  bikesAllowed: boolean;
  isPublic: boolean;
};
export type TrailActionState = { status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "error"; trailId?: string };
type TrailChange =
  | { kind: "archive"; tenantId: string; id: string }
  | { kind: "save"; tenantId: string; id: string | null; parentId: string | null; en: string; fr: string; difficulty: string; dogsAllowed: boolean; bikesAllowed: boolean; isPublic: boolean };

export async function getTrails(userId: string, tenantId: string): Promise<Trail[]> {
  if (!uuidPattern.test(tenantId)) return [];
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true), set_config('app.tenant_id', ${tenantId}, true)`);
    const rows = await tx.execute<Trail>(sql`
      select t.id, t.parent_id as "parentId", n.en, n.fr, t.difficulty,
        t.dogs_allowed as "dogsAllowed", t.bikes_allowed as "bikesAllowed", t.is_public as "isPublic"
      from trails t join multilingual_texts n on n.tenant_id = t.tenant_id and n.id = t.name_id
      join organization_memberships m on m.tenant_id = t.tenant_id and m.user_id = ${userId}
      where t.tenant_id = ${tenantId} and t.archived_at is null
      order by coalesce(n.en, n.fr), t.id`);
    return [...rows];
  });
}

export async function changeTrail(actorId: string, change: TrailChange): Promise<TrailActionState> {
  if (!uuidPattern.test(change.tenantId) || (change.id !== null && !uuidPattern.test(change.id))) return { status: "invalid" };
  if (change.kind === "save" && (
    (change.parentId !== null && !uuidPattern.test(change.parentId)) ||
    !difficulties.includes(change.difficulty) ||
    change.en.length > 120 || change.fr.length > 120
  )) return { status: "invalid" };

  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${change.tenantId}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
    const [actor] = await tx.execute<{ role: string; target_languages: string[] }>(sql`
      select r.name as role, o.target_languages from organizations o
      join organization_memberships m on m.tenant_id = o.id and m.user_id = ${actorId}
      join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
      join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
      where o.id = ${change.tenantId}`);
    if (!actor || !["owner", "admin"].includes(actor.role)) return { status: "forbidden" };
    if (!actor.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");

    if (change.kind === "archive") {
      const rows = await tx.execute(sql`
        with recursive descendants(id) as (
          select id from trails where tenant_id = ${change.tenantId} and id = ${change.id} and archived_at is null
          union
          select t.id from trails t join descendants d on t.parent_id = d.id
          where t.tenant_id = ${change.tenantId} and t.archived_at is null
        )
        update trails set archived_at = now(), updated_at = now()
        where tenant_id = ${change.tenantId} and id in (select id from descendants) returning id`);
      return { status: rows.length ? "success" : "conflict" };
    }

    const names: Record<Locale, string> = { en: change.en.trim(), fr: change.fr.trim() };
    if (actor.target_languages.some((language) => !names[language])) return { status: "invalid" };
    if (change.id) {
      const [trail] = await tx.execute<{ name_id: string }>(sql`
        select name_id from trails where tenant_id = ${change.tenantId} and id = ${change.id} and archived_at is null`);
      if (!trail) return { status: "conflict" };
    }
    if (change.parentId) {
      const [parent] = await tx.execute<{ id: string }>(sql`
        with recursive ancestors(id, parent_id) as (
          select id, parent_id from trails where tenant_id = ${change.tenantId} and id = ${change.parentId} and archived_at is null
          union
          select t.id, t.parent_id from trails t join ancestors a on t.id = a.parent_id
          where t.tenant_id = ${change.tenantId}
        )
        select id from ancestors where id = ${change.parentId}
          and not exists (select 1 from ancestors where id = ${change.id})`);
      if (!parent) return { status: "conflict" };
    }
    if (change.id) {
      await tx.execute(sql`update multilingual_texts set en = ${names.en || null}, fr = ${names.fr || null}
        where tenant_id = ${change.tenantId} and id = (select name_id from trails where tenant_id = ${change.tenantId} and id = ${change.id})`);
      await tx.execute(sql`update trails set parent_id = ${change.parentId}, difficulty = ${change.difficulty},
        dogs_allowed = ${change.dogsAllowed}, bikes_allowed = ${change.bikesAllowed}, is_public = ${change.isPublic}, updated_at = now()
        where tenant_id = ${change.tenantId} and id = ${change.id}`);
    } else {
      const [name] = await tx.execute<{ id: string }>(sql`
        insert into multilingual_texts (tenant_id, en, fr) values (${change.tenantId}, ${names.en || null}, ${names.fr || null}) returning id`);
      if (!name) throw new Error("Trail name could not be created.");
      const [created] = await tx.execute<{ id: string }>(sql`
        insert into trails (tenant_id, name_id, parent_id, difficulty, dogs_allowed, bikes_allowed, is_public)
        values (${change.tenantId}, ${name.id}, ${change.parentId}, ${change.difficulty}, ${change.dogsAllowed}, ${change.bikesAllowed}, ${change.isPublic}) returning id`);
      if (!created) throw new Error("Trail could not be created.");
      return { status: "success", trailId: created.id };
    }
    return { status: "success" };
  });
}
