import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import type { TrailOptionLabel } from "./trail-options";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TrailConditionUpdate = {
  id: string;
  statusId: string;
  statusEn: string | null;
  statusFr: string | null;
  effectiveAt: Date;
  conditionTags: TrailOptionLabel[];
};
export type TrailConditionUpdateData = {
  accessDenied?: true;
  invalidSelection: boolean;
  trails: { id: string; parentId: string | null; en: string | null; fr: string | null; isPublic: boolean }[];
  selectedTrail: { id: string; parentId: string | null; en: string | null; fr: string | null; isPublic: boolean } | null;
  statuses: TrailOptionLabel[];
  conditionTags: TrailOptionLabel[];
  updates: TrailConditionUpdate[];
  canCreate: boolean;
};
export type TrailConditionUpdateActionState = {
  status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "missingStatus" | "error";
  count?: number;
};
export type ConditionTagOperation = "keep" | "add" | "remove" | "replace";

export async function getTrailConditionUpdateData(
  userId: string,
  tenantId: string,
  requestedTrailId?: string,
): Promise<TrailConditionUpdateData> {
  if (!uuidPattern.test(tenantId) || (requestedTrailId && !uuidPattern.test(requestedTrailId))) {
    return {
      invalidSelection: Boolean(requestedTrailId),
      trails: [],
      selectedTrail: null,
      statuses: [],
      conditionTags: [],
      updates: [],
      canCreate: false,
    };
  }

  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true), set_config('app.tenant_id', ${tenantId}, true)`);
    const [membership] = await tx.execute(sql`
      select 1 from organization_memberships
      where tenant_id = ${tenantId} and user_id = ${userId}`);
    if (!membership) {
      return {
        accessDenied: true,
        invalidSelection: false,
        trails: [],
        selectedTrail: null,
        statuses: [],
        conditionTags: [],
        updates: [],
        canCreate: false,
      };
    }
    const [access] = await tx.execute<{ allowed: boolean }>(sql`
      select organization_can(${tenantId}::uuid, 'trails_read')
        and organization_can(${tenantId}::uuid, 'trail_condition_updates_read')
        and organization_can(${tenantId}::uuid, 'trail_statuses_read')
        and organization_can(${tenantId}::uuid, 'trail_condition_tags_read') as allowed`);
    if (!access?.allowed) {
      return {
        accessDenied: true,
        invalidSelection: false,
        trails: [],
        selectedTrail: null,
        statuses: [],
        conditionTags: [],
        updates: [],
        canCreate: false,
      };
    }
    const trails = await tx.execute<TrailConditionUpdateData["trails"][number]>(sql`
      select t.id, t.parent_id as "parentId", n.en, n.fr, t.is_public as "isPublic"
      from trails t join multilingual_texts n on n.tenant_id = t.tenant_id and n.id = t.name_id
      where t.tenant_id = ${tenantId} and t.archived_at is null
      order by lower(coalesce(n.en, n.fr)), t.id`);
    const selectedTrail = requestedTrailId
      ? trails.find((trail) => trail.id === requestedTrailId) ?? null
      : trails[0] ?? null;
    if (requestedTrailId && !selectedTrail) {
      return {
        invalidSelection: true,
        trails: [...trails],
        selectedTrail: null,
        statuses: [],
        conditionTags: [],
        updates: [],
        canCreate: false,
      };
    }

    const statuses = await tx.execute<TrailOptionLabel>(sql`
      select s.id, n.en, n.fr from trail_statuses s
      join multilingual_texts n on n.tenant_id = s.tenant_id and n.id = s.name_id
      where s.tenant_id = ${tenantId}
      order by lower(coalesce(n.en, n.fr)), s.id`);
    const conditionTags = await tx.execute<TrailOptionLabel>(sql`
      select c.id, n.en, n.fr from trail_condition_tags c
      join multilingual_texts n on n.tenant_id = c.tenant_id and n.id = c.name_id
      where c.tenant_id = ${tenantId}
      order by lower(coalesce(n.en, n.fr)), c.id`);
    const [permission] = await tx.execute<{ allowed: boolean }>(
      sql`select organization_can(${tenantId}::uuid, 'trail_condition_updates_create') as allowed`,
    );
    if (!permission) throw new Error("Trail condition update permissions could not be loaded.");

    const updates = selectedTrail
      ? await tx.execute<TrailConditionUpdate>(sql`
          select r.id, r.status_id as "statusId", sn.en as "statusEn", sn.fr as "statusFr",
            r.effective_at as "effectiveAt",
            coalesce((
              select json_agg(json_build_object('id', c.id, 'en', cn.en, 'fr', cn.fr)
                order by lower(coalesce(cn.en, cn.fr)), c.id)
              from trail_condition_update_tags rc
              join trail_condition_tags c on c.tenant_id = rc.tenant_id and c.id = rc.condition_tag_id
              join multilingual_texts cn on cn.tenant_id = c.tenant_id and cn.id = c.name_id
              where rc.tenant_id = r.tenant_id and rc.condition_update_id = r.id
            ), '[]'::json) as "conditionTags"
          from trail_condition_updates r
          join scheduled_actions a on a.tenant_id = r.tenant_id and a.id = r.action_id
          join trail_statuses s on s.tenant_id = r.tenant_id and s.id = r.status_id
          join multilingual_texts sn on sn.tenant_id = s.tenant_id and sn.id = s.name_id
          where r.tenant_id = ${tenantId} and r.trail_id = ${selectedTrail.id}
            and r.effective_at <= now() and a.applied_at is not null
          order by r.effective_at desc, a.sequence desc`)
      : [];

    return {
      invalidSelection: false,
      trails: [...trails],
      selectedTrail,
      statuses: [...statuses],
      conditionTags: [...conditionTags],
      updates: [...updates],
      canCreate: permission.allowed,
    };
  });
}

export async function createTrailConditionUpdate(
  actorId: string,
  tenantId: string,
  trailIds: string[],
  statusId: string | null,
  conditionTagOperation: ConditionTagOperation,
  conditionTagIds: string[],
): Promise<TrailConditionUpdateActionState> {
  if (
    !uuidPattern.test(tenantId) ||
    !trailIds.length ||
    trailIds.some((id) => !uuidPattern.test(id)) ||
    new Set(trailIds).size !== trailIds.length ||
    (statusId !== null && !uuidPattern.test(statusId)) ||
    !["keep", "add", "remove", "replace"].includes(conditionTagOperation) ||
    conditionTagIds.some((id) => !uuidPattern.test(id)) ||
    new Set(conditionTagIds).size !== conditionTagIds.length ||
    (conditionTagOperation === "keep" && conditionTagIds.length > 0) ||
    ((conditionTagOperation === "add" || conditionTagOperation === "remove") && conditionTagIds.length === 0)
  ) {
    return { status: "invalid" };
  }

  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${tenantId}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${tenantId}, 0))`);
    const [actor] = await tx.execute<{ allowed: boolean }>(sql`
      select organization_can(${tenantId}::uuid, 'trail_condition_updates_create')
        and organization_can(${tenantId}::uuid, 'trails_read')
        and organization_can(${tenantId}::uuid, 'trail_statuses_read')
        and organization_can(${tenantId}::uuid, 'trail_condition_tags_read') as allowed
      from organization_memberships
      where tenant_id = ${tenantId} and user_id = ${actorId}`);
    if (!actor?.allowed) return { status: "forbidden" };

    const trailIdList = sql.join(trailIds.map((id) => sql`${id}::uuid`), sql`, `);
    const trails = await tx.execute<{ id: string; status_id: string | null; condition_tag_ids: string[] }>(sql`
      select t.id, latest.status_id, coalesce((
        select array_agg(rc.condition_tag_id::text)
        from trail_condition_update_tags rc
        where rc.tenant_id = t.tenant_id and rc.condition_update_id = latest.id
      ), array[]::text[]) as condition_tag_ids
      from trails t
      left join lateral (
        select r.id, r.status_id
        from trail_condition_updates r join scheduled_actions a on a.tenant_id = r.tenant_id and a.id = r.action_id
        where r.tenant_id = t.tenant_id and r.trail_id = t.id
          and r.effective_at <= clock_timestamp() and a.applied_at is not null
        order by r.effective_at desc, a.sequence desc limit 1
      ) latest on true
      where t.tenant_id = ${tenantId} and t.id in (${trailIdList}) and t.archived_at is null`);
    if (trails.length !== trailIds.length) return { status: "conflict" };
    if (!statusId && trails.some((trail) => !trail.status_id)) return { status: "missingStatus" };

    if (statusId) {
      const [status] = await tx.execute<{ id: string }>(sql`
        select id from trail_statuses where tenant_id = ${tenantId} and id = ${statusId}`);
      if (!status) return { status: "invalid" };
    }

    if (conditionTagIds.length) {
      const conditionIdList = sql.join(conditionTagIds.map((id) => sql`${id}::uuid`), sql`, `);
      const foundConditions = await tx.execute<{ id: string }>(sql`
        select id from trail_condition_tags where tenant_id = ${tenantId} and id in (${conditionIdList})`);
      if (foundConditions.length !== conditionTagIds.length) return { status: "invalid" };
    }

    const [timestamp] = await tx.execute<{ effective_at: Date }>(
      sql`select clock_timestamp() as effective_at`,
    );
    if (!timestamp) throw new Error("The condition update effective time could not be determined.");
    const entries = trails.map((trail) => {
      const labels = new Set(conditionTagOperation === "replace" ? [] : trail.condition_tag_ids);
      if (conditionTagOperation === "add" || conditionTagOperation === "replace") {
        for (const id of conditionTagIds) labels.add(id);
      } else if (conditionTagOperation === "remove") {
        for (const id of conditionTagIds) labels.delete(id);
      }
      return {
        trail_id: trail.id,
        action_id: randomUUID(),
        condition_update_id: randomUUID(),
        status_id: statusId ?? trail.status_id,
        condition_tag_ids: [...labels],
      };
    });
    const json = JSON.stringify(entries);
    await tx.execute(sql`
      insert into scheduled_actions
        (id, tenant_id, trail_id, status_id, reset_condition_tags, author_id, effective_at, applied_at)
      select action_id, ${tenantId}::uuid, trail_id, status_id, true, ${actorId},
        ${timestamp.effective_at}, ${timestamp.effective_at}
      from jsonb_to_recordset(${json}::text::jsonb) as x(action_id uuid, trail_id uuid, status_id uuid)`);
    await tx.execute(sql`
      insert into trail_condition_updates (id, tenant_id, trail_id, action_id, status_id, author_id, effective_at)
      select condition_update_id, ${tenantId}::uuid, trail_id, action_id, status_id, ${actorId}, ${timestamp.effective_at}
      from jsonb_to_recordset(${json}::text::jsonb) as x(condition_update_id uuid, trail_id uuid, action_id uuid, status_id uuid)`);
    await tx.execute(sql`
      insert into scheduled_action_tags (tenant_id, action_id, condition_tag_id, operation)
      select ${tenantId}::uuid, x.action_id, c.value::uuid, 'add'
      from jsonb_to_recordset(${json}::text::jsonb) as x(action_id uuid, condition_tag_ids jsonb)
      cross join lateral jsonb_array_elements_text(x.condition_tag_ids) as c(value)`);
    await tx.execute(sql`
      insert into trail_condition_update_tags (tenant_id, condition_update_id, condition_tag_id)
      select ${tenantId}::uuid, x.condition_update_id, c.value::uuid
      from jsonb_to_recordset(${json}::text::jsonb) as x(condition_update_id uuid, condition_tag_ids jsonb)
      cross join lateral jsonb_array_elements_text(x.condition_tag_ids) as c(value)`);

    return { status: "success", count: trails.length };
  });
}

export async function getPublicTrailConditionUpdate(trailId: string): Promise<{
  trailId: string;
  trailEn: string | null;
  trailFr: string | null;
  effectiveAt: Date | null;
  statusEn: string | null;
  statusFr: string | null;
  conditionTags: { en: string | null; fr: string | null }[];
} | null> {
  if (!uuidPattern.test(trailId)) return null;
  return getDb().transaction(async (tx) => {
    const rows = await tx.execute<{
      trailId: string;
      trailEn: string | null;
      trailFr: string | null;
      effectiveAt: Date | null;
      statusEn: string | null;
      statusFr: string | null;
      conditionTags: { en: string | null; fr: string | null }[];
    }>(sql`select * from get_public_trail_condition_update(${trailId}::uuid)`);
    return rows[0] ?? null;
  });
}
