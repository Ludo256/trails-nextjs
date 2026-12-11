import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isLocale, type Locale } from "@/src/lib/translations";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxTrailsPerDisplay = 500;

export const displayFields = [
  "showStatus", "showComments", "showDescription", "showLastUpdated",
  "showDifficulty", "showDogsAllowed", "showBikesAllowed",
] as const;
export type DisplayField = (typeof displayFields)[number];

export type Display = { id: string; publicId: string; en: string | null; fr: string | null; isPublic: boolean; trailIds: string[] } & Record<DisplayField, boolean>;
export type DisplayActionState = {
  status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "error";
  displayId?: string;
};
type DisplayChange =
  | { kind: "delete"; tenantId: string; id: string }
  | ({ kind: "save"; tenantId: string; id: string | null; en: string; fr: string; trailIds: string[]; isPublic: boolean } & Record<DisplayField, boolean>);

export type DisplayReadResult = { status: "forbidden" } | { status: "success"; displays: Display[] };

export async function getDisplays(userId: string, tenantId: string): Promise<DisplayReadResult> {
  if (!uuidPattern.test(tenantId)) return { status: "forbidden" };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true), set_config('app.tenant_id', ${tenantId}, true)`);
    const [access] = await tx.execute<{ allowed: boolean }>(
      sql`select organization_can(${tenantId}::uuid, 'displays_read') as allowed`,
    );
    if (!access?.allowed) return { status: "forbidden" };
    const rows = await tx.execute<Display>(sql`
      select d.id, d.public_id as "publicId", n.en, n.fr, d.is_public as "isPublic",
        d.show_status as "showStatus", d.show_comments as "showComments", d.show_description as "showDescription",
        d.show_last_updated as "showLastUpdated", d.show_difficulty as "showDifficulty",
        d.show_dogs_allowed as "showDogsAllowed", d.show_bikes_allowed as "showBikesAllowed",
        coalesce((select jsonb_agg(dt.trail_id order by dt.position)
          from display_trails dt join trails t on t.tenant_id = dt.tenant_id and t.id = dt.trail_id
          where dt.tenant_id = d.tenant_id and dt.display_id = d.id and t.archived_at is null), '[]'::jsonb) as "trailIds"
      from displays d
      join multilingual_texts n on n.tenant_id = d.tenant_id and n.id = d.name_id
      join organization_memberships m on m.tenant_id = d.tenant_id and m.user_id = ${userId}
      where d.tenant_id = ${tenantId}
      order by lower(coalesce(n.en, n.fr)), d.id`);
    return { status: "success", displays: [...rows] };
  });
}

export async function changeDisplay(actorId: string, change: DisplayChange): Promise<DisplayActionState> {
  if (!uuidPattern.test(change.tenantId) || (change.id !== null && !uuidPattern.test(change.id))) return { status: "invalid" };
  if (change.kind === "save") {
    if (change.en.trim().length > 120 || change.fr.trim().length > 120 || change.trailIds.length > maxTrailsPerDisplay ||
        change.trailIds.some((id) => !uuidPattern.test(id)) ||
        new Set(change.trailIds).size !== change.trailIds.length) return { status: "invalid" };
  }

  return getDb().transaction(async (tx): Promise<DisplayActionState> => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${change.tenantId}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
    const permission = change.kind === "delete" ? "displays_delete" : change.id ? "displays_update" : "displays_create";
    const [actor] = await tx.execute<{ allowed: boolean; target_languages: string[] }>(sql`
      select organization_can(o.id, ${permission}) as allowed, o.target_languages from organizations o
      join organization_memberships m on m.tenant_id = o.id and m.user_id = ${actorId}
      where o.id = ${change.tenantId}`);
    if (!actor?.allowed) return { status: "forbidden" };
    if (!actor.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");
    if (change.kind === "save") {
      const [trailAccess] = await tx.execute<{ allowed: boolean }>(
        sql`select organization_can(${change.tenantId}::uuid, 'trails_read') as allowed`,
      );
      if (!trailAccess?.allowed) return { status: "forbidden" };
    }

    if (change.kind === "delete") {
      const rows = await tx.execute<{ name_id: string }>(sql`
        delete from displays where tenant_id = ${change.tenantId} and id = ${change.id} returning name_id`);
      if (!rows[0]) return { status: "conflict" };
      await tx.execute(sql`delete from multilingual_texts where tenant_id = ${change.tenantId} and id = ${rows[0].name_id}`);
      return { status: "success" };
    }

    if (change.trailIds.length) {
      const found = await tx.execute(sql`
        select id from trails where tenant_id = ${change.tenantId} and archived_at is null
          and id in (${sql.join(change.trailIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
      if (found.length !== change.trailIds.length) return { status: "conflict" };
    }

    const names: Record<Locale, string> = { en: change.en.trim(), fr: change.fr.trim() };
    if (actor.target_languages.some((language) => !names[language as Locale])) return { status: "invalid" };
    let displayId = change.id;
    if (displayId) {
      const rows = await tx.execute(sql`
        update displays set is_public = ${change.isPublic}, show_status = ${change.showStatus}, show_comments = ${change.showComments},
          show_description = ${change.showDescription}, show_last_updated = ${change.showLastUpdated},
          show_difficulty = ${change.showDifficulty}, show_dogs_allowed = ${change.showDogsAllowed},
          show_bikes_allowed = ${change.showBikesAllowed}, updated_at = now()
        where tenant_id = ${change.tenantId} and id = ${displayId} returning id`);
      if (!rows.length) return { status: "conflict" };
      await tx.execute(sql`update multilingual_texts set en = ${names.en || null}, fr = ${names.fr || null}
        where tenant_id = ${change.tenantId} and id = (select name_id from displays where tenant_id = ${change.tenantId} and id = ${displayId})`);
      await tx.execute(sql`delete from display_trails where tenant_id = ${change.tenantId} and display_id = ${displayId}`);
    } else {
      const nameId = randomUUID();
      await tx.execute(sql`
        insert into multilingual_texts (id, tenant_id, en, fr)
        values (${nameId}, ${change.tenantId}, ${names.en || null}, ${names.fr || null})`);
      const [created] = await tx.execute<{ id: string }>(sql`
        insert into displays (tenant_id, name_id, is_public, show_status, show_comments, show_description, show_last_updated,
          show_difficulty, show_dogs_allowed, show_bikes_allowed)
        values (${change.tenantId}, ${nameId}, ${change.isPublic}, ${change.showStatus}, ${change.showComments}, ${change.showDescription},
          ${change.showLastUpdated}, ${change.showDifficulty}, ${change.showDogsAllowed}, ${change.showBikesAllowed})
        returning id`);
      if (!created) throw new Error("Display could not be created.");
      displayId = created.id;
    }
    if (change.trailIds.length) {
      await tx.execute(sql`
        insert into display_trails (tenant_id, display_id, trail_id, position)
        values ${sql.join(change.trailIds.map((trailId, position) => sql`(${change.tenantId}::uuid, ${displayId}::uuid, ${trailId}::uuid, ${position})`), sql`, `)}`);
    }
    return { status: "success", displayId };
  });
}

export type PublicDisplay = {
  nameEn: string | null;
  nameFr: string | null;
  trails: {
    trailEn: string | null;
    trailFr: string | null;
    difficulty: "easy" | "moderate" | "hard" | "very_hard" | "extreme";
    dogsAllowed: boolean;
    bikesAllowed: boolean;
    effectiveAt: string | null;
    statusEn: string | null;
    statusFr: string | null;
    description: string | null;
    conditions: { en: string | null; fr: string | null }[];
  }[];
} & Record<DisplayField, boolean>;

export async function getPublicDisplay(publicId: string, actorId?: string): Promise<PublicDisplay | null> {
  if (!/^[0-9a-f]{16}$/.test(publicId)) return null;
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId ?? ""}, true)`);
    const rows = await tx.execute<{ display: PublicDisplay | null }>(sql`select get_public_display(${publicId}) as display`);
    return rows[0]?.display ?? null;
  });
}
