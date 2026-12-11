import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isForeignKeyViolation } from "@/src/lib/database-errors";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
type ResultStatus = "invalid" | "forbidden" | "notFound";
type Actor = string | null;
export type TrailReport = {
  id: string;
  trailId: string;
  text: string;
  observedAt: Date;
  createdAt: Date;
  unreliable: boolean;
  authorId: string | null;
};
export type PublicReportPermissions = { create: boolean; read: boolean };

function validObservation(value: string): boolean {
  if (!utcPattern.test(value)) return false;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.getTime() > Date.now()) return false;
  const [whole, fraction = ""] = value.slice(0, -1).split(".");
  return parsed.toISOString() === `${whole}.${fraction.padEnd(3, "0")}Z`;
}

async function setContext(tx: Pick<ReturnType<typeof getDb>, "execute">, actor: Actor, tenantId: string) {
  await tx.execute(sql`select set_config('app.user_id', ${actor ?? ""}, true), set_config('app.tenant_id', ${tenantId}, true)`);
}

export async function listTrailReports(actor: Actor, tenantId: string, trailId: string):
  Promise<{ status: ResultStatus } | { status: "success"; reports: TrailReport[] }> {
  if (!uuidPattern.test(tenantId) || !uuidPattern.test(trailId)) return { status: "invalid" };
  return getDb().transaction(async (tx) => {
    await setContext(tx, actor, tenantId);
    const [access] = await tx.execute<{ allowed: boolean; exists: boolean; member: boolean }>(sql`
      select trail_report_can(${tenantId}::uuid, 'read') as allowed,
        trail_report_trail_exists(${tenantId}::uuid, ${trailId}::uuid, 'read') as exists,
        organization_member(${tenantId}::uuid) as member`);
    if (!access) throw new Error("Trail report access could not be determined.");
    if (!access.allowed) return { status: "forbidden" };
    if (!access.exists) return { status: "notFound" };
    const reports = await tx.execute<TrailReport>(sql`
      select id, trail_id as "trailId", text, observed_at as "observedAt", created_at as "createdAt",
        unreliable, case when ${access.member} then author_id else null end as "authorId"
      from trail_reports where tenant_id = ${tenantId} and trail_id = ${trailId}
      order by observed_at desc, created_at desc, id desc`);
    return { status: "success", reports: [...reports] };
  });
}

export async function createTrailReport(actor: Actor, tenantId: string, trailId: string, text: string, observedAt: string):
  Promise<{ status: ResultStatus } | { status: "success"; id: string }> {
  if (!uuidPattern.test(tenantId) || !uuidPattern.test(trailId) ||
      !text.trim() || text.includes("\0") || Array.from(text).length > 10000 || !validObservation(observedAt)) return { status: "invalid" };
  try {
    return await getDb().transaction(async (tx) => {
      await setContext(tx, actor, tenantId);
      const [access] = await tx.execute<{ allowed: boolean; exists: boolean }>(sql`
        select trail_report_can(${tenantId}::uuid, 'create') as allowed,
          trail_report_trail_exists(${tenantId}::uuid, ${trailId}::uuid, 'create') as exists`);
      if (!access) throw new Error("Trail report access could not be determined.");
      if (!access.allowed) return { status: "forbidden" };
      if (!access.exists) return { status: "notFound" };
      const id = randomUUID();
      await tx.execute(sql`insert into trail_reports (id, tenant_id, trail_id, author_id, text, observed_at)
        values (${id}, ${tenantId}, ${trailId}, ${actor}, ${text.trim()}, ${observedAt}::timestamptz)`);
      return { status: "success", id };
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) return { status: "notFound" };
    throw error;
  }
}

export async function setTrailReportUnreliable(actor: Actor, tenantId: string, reportId: string, unreliable: boolean):
  Promise<{ status: ResultStatus | "success" }> {
  if (!uuidPattern.test(tenantId) || !uuidPattern.test(reportId)) return { status: "invalid" };
  if (!actor) return { status: "forbidden" };
  return getDb().transaction(async (tx) => {
    await setContext(tx, actor, tenantId);
    const [access] = await tx.execute<{ allowed: boolean }>(sql`
      select organization_can(${tenantId}::uuid, 'trail_reports_mark_unreliable') as allowed`);
    if (!access) throw new Error("Trail report moderation permission could not be determined.");
    if (!access.allowed) return { status: "forbidden" };
    const [result] = await tx.execute<{ changed: boolean }>(sql`
      select set_trail_report_reliability(${tenantId}::uuid, ${reportId}::uuid, ${unreliable}) as changed`);
    if (!result) throw new Error("Trail report reliability could not be updated.");
    return { status: result.changed ? "success" : "notFound" };
  });
}

export async function getPublicReportPermissions(actor: string, tenantId: string):
  Promise<{ status: ResultStatus } | { status: "success"; permissions: PublicReportPermissions }> {
  if (!uuidPattern.test(tenantId)) return { status: "invalid" };
  return getDb().transaction(async (tx) => {
    await setContext(tx, actor, tenantId);
    const [permissions] = await tx.execute<PublicReportPermissions>(sql`
      select "create", "read" from trail_report_public_permissions where id = ${tenantId}`);
    return permissions ? { status: "success", permissions } : { status: "forbidden" };
  });
}

export async function setPublicReportPermissions(actor: string, tenantId: string, permissions: PublicReportPermissions):
  Promise<{ status: ResultStatus | "success" }> {
  if (!uuidPattern.test(tenantId) || typeof permissions.create !== "boolean" || typeof permissions.read !== "boolean") {
    return { status: "invalid" };
  }
  return getDb().transaction(async (tx) => {
    await setContext(tx, actor, tenantId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${tenantId}, 0))`);
    const [current] = await tx.execute<PublicReportPermissions & { canCreate: boolean; canRead: boolean }>(sql`
      select "create", "read", organization_can(id, 'trail_reports_create') as "canCreate",
        organization_can(id, 'trail_reports_read') as "canRead"
      from trail_report_public_permissions where id = ${tenantId} for update`);
    if (!current) return { status: "forbidden" };
    if ((permissions.create && !current.create && !current.canCreate) ||
        (permissions.read && !current.read && !current.canRead)) return { status: "forbidden" };
    const updated = await tx.execute(sql`update trail_report_public_permissions
      set "create" = ${permissions.create}, "read" = ${permissions.read} where id = ${tenantId} returning id`);
    if (!updated.length) throw new Error("Public trail report permissions could not be updated.");
    return { status: "success" };
  });
}
