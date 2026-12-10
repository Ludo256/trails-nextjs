import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isLocale, type Locale } from "./translations";
import { permissionKeys, type Permissions } from "./role-permissions";
import { isForeignKeyViolation } from "./database-errors";

type OrganizationSummary = { id: string; name: string };
export type CustomRole = Permissions & { id: string; en: string | null; fr: string | null };
type Member = { id: string; name: string; email: string; roleId: string | null; isOwner: boolean; roleEn: string | null; roleFr: string | null };
export type ReportOption = {
  id: string;
  type: "status" | "condition";
  en: string | null;
  fr: string | null;
};
export type OrganizationView = {
  organizations: OrganizationSummary[];
  selected: (OrganizationSummary & {
    languages: Locale[];
    isOwner: boolean;
    permissions: Permissions;
    roles: CustomRole[];
    members: Member[];
    reportOptions: ReportOption[];
    reportOptionPageSize: number;
    reportOptionCounts: { status: number; condition: number };
    reportOptionTotal: number;
    reportOptionPageCount: number;
  }) | null;
  invalidSelection: boolean;
};
export type ReportOptionSelection = {
  type: "status" | "condition";
  query: string;
  missingTranslations: boolean;
  page: number;
};

export type OrganizationActionState = {
  status: "idle" | "success" | "invalid" | "forbidden" | "invalidInvitation" | "error";
  invitationUrl?: string;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function hasOrganization(userId: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    const rows = await tx.execute(sql`select 1 from organization_memberships where user_id = ${userId} limit 1`);
    return rows.length > 0;
  });
}

export async function createOrganization(userId: string, name: string): Promise<OrganizationActionState> {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 120) return { status: "invalid" };
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    await tx.execute(sql`select create_organization(${randomUUID()}::uuid, ${trimmed})`);
  });
  return { status: "success" };
}

export async function acceptInvitation(userId: string, value: string): Promise<OrganizationActionState> {
  let token = value.trim();
  if (token.includes("#invite=")) token = token.slice(token.indexOf("#invite=") + 8);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { status: "invalidInvitation" };
  const hash = createHash("sha256").update(token).digest("hex");
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    const [row] = await tx.execute<{ tenant_id: string | null }>(
      sql`select accept_organization_invitation(${hash}) as tenant_id`,
    );
    return { status: row?.tenant_id ? "success" : "invalidInvitation" };
  });
}

export async function getOrganizationView(
  userId: string,
  selectedId?: string,
  reportOptionSelection?: ReportOptionSelection,
): Promise<OrganizationView> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    const memberships = await tx.execute<{ tenant_id: string }>(
      sql`select tenant_id from organization_memberships where user_id = ${userId}`,
    );
    const organizations: OrganizationSummary[] = [];
    for (const membership of memberships) {
      await tx.execute(sql`select set_config('app.tenant_id', ${membership.tenant_id}, true)`);
      const rows = await tx.execute<OrganizationSummary>(
        sql`select o.id, o.name from organizations o
          join organization_memberships m on m.tenant_id = o.id and m.user_id = ${userId}
          where o.id = ${membership.tenant_id}`,
      );
      if (rows[0]) organizations.push(rows[0]);
    }
    organizations.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    if (selectedId && !organizations.some((organization) => organization.id === selectedId)) {
      return { organizations, selected: null, invalidSelection: true };
    }
    const organization = organizations.find((item) => item.id === selectedId) ?? organizations[0];
    if (!organization) return { organizations, selected: null, invalidSelection: false };

    await tx.execute(sql`select set_config('app.tenant_id', ${organization.id}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${organization.id}, 0))`);
    const [details] = await tx.execute<{ target_languages: string[]; is_owner: boolean }>(
      sql`select o.target_languages, coalesce(r.name = 'owner', false) as is_owner
        from organizations o
        join organization_memberships m on m.tenant_id = o.id and m.user_id = ${userId}
        left join user_roles ur on ur.tenant_id = o.id and ur.user_id = ${userId}
        left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
        where o.id = ${organization.id}`,
    );
    if (!details) return { organizations: [], selected: null, invalidSelection: true };
    if (!details.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");
    const members = await tx.execute<Member>(
      sql`select u.id, u.name, u.email, r.id as "roleId", coalesce(r.name = 'owner', false) as "isOwner",
          n.en as "roleEn", n.fr as "roleFr"
        from organization_memberships m
        join "user" u on u.id = m.user_id
        left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
        left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
        left join multilingual_texts n on n.tenant_id = r.tenant_id and n.id = r.name_id
        where m.tenant_id = ${organization.id}
        order by u.name, u.id`,
    );
    const roleColumns = sql.join(permissionKeys.map((key) => sql`r.${sql.identifier(key)}`), sql`, `);
    const roles = await tx.execute<CustomRole>(sql`
      select r.id, n.en, n.fr, ${roleColumns} from roles r
      join multilingual_texts n on n.tenant_id = r.tenant_id and n.id = r.name_id
      where r.tenant_id = ${organization.id} and r.name is null
      order by lower(coalesce(n.en, n.fr)), r.id`);
    const permissionColumns = sql.join(permissionKeys.map((key) =>
      sql`organization_can(${organization.id}::uuid, ${key}) as ${sql.identifier(key)}`), sql`, `);
    const [permissions] = await tx.execute<Permissions>(sql`select ${permissionColumns}`);
    if (!permissions) throw new Error("Organization permissions could not be loaded.");
    const [statusCounts] = await tx.execute<{ count: number }>(
      sql`select count(*)::int as count from trail_statuses where tenant_id = ${organization.id}`,
    );
    const [conditionCounts] = await tx.execute<{ count: number }>(
      sql`select count(*)::int as count from trail_conditions where tenant_id = ${organization.id}`,
    );
    let reportOptions: ReportOption[] = [];
    const reportOptionPageSize = 25;
    let reportOptionTotal = 0;
    let reportOptionPageCount = 1;
    if (reportOptionSelection) {
      const { type, query, missingTranslations, page } = reportOptionSelection;
      const table = type === "status" ? "trail_statuses" : "trail_conditions";
      const missingLanguageConditions = details.target_languages.map((language) =>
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
        where o.tenant_id = ${organization.id} and ${queryFilter} and ${missingFilter}`);
      reportOptionTotal = total?.count ?? 0;
      reportOptionPageCount = Math.max(1, Math.ceil(reportOptionTotal / reportOptionPageSize));
      const safePage = Math.min(page, reportOptionPageCount);
      const options = await tx.execute<Omit<ReportOption, "type">>(sql`
        select o.id, n.en, n.fr from ${sql.identifier(table)} o
        join multilingual_texts n on n.tenant_id = o.tenant_id and n.id = o.name_id
        where o.tenant_id = ${organization.id} and ${queryFilter} and ${missingFilter}
        order by lower(coalesce(n.en, n.fr)), o.id
        limit ${reportOptionPageSize} offset ${(safePage - 1) * reportOptionPageSize}`);
      reportOptions = options.map((option) => ({ ...option, type }));
    }
    return {
      organizations,
      selected: {
        ...organization,
        languages: details.target_languages,
        isOwner: details.is_owner,
        permissions,
        roles: [...roles],
        members: [...members],
        reportOptions,
        reportOptionPageSize,
        reportOptionCounts: {
          status: statusCounts?.count ?? 0,
          condition: conditionCounts?.count ?? 0,
        },
        reportOptionTotal,
        reportOptionPageCount,
      },
      invalidSelection: false,
    };
  });
}

type Mutation =
  | { kind: "invite"; tenantId: string; email: string; roleId: string | null }
  | { kind: "role"; tenantId: string; userId: string; roleId: string | null }
  | { kind: "remove"; tenantId: string; userId: string }
  | { kind: "languages"; tenantId: string; languages: Locale[] };

export type ReportOptionActionState = {
  status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "error";
};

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
  if (change.operation === "save") {
    if (change.en.trim().length > 120 || change.fr.trim().length > 120) {
      return { status: "invalid" };
    }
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
        const created = await tx.execute(sql`
          insert into ${sql.identifier(table)} (tenant_id, name_id)
          values (${change.tenantId}, ${name.id}) returning id`);
        if (created.length === 0) throw new Error("Report option could not be created.");
      }
      return { status: "success" };
    });
  } catch (error) {
    if (change.operation === "delete" && isForeignKeyViolation(error)) return { status: "conflict" };
    throw error;
  }
}

export async function changeOrganization(actorId: string, change: Mutation): Promise<OrganizationActionState> {
  if (!uuidPattern.test(change.tenantId)) return { status: "invalid" };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true)`);
    await tx.execute(sql`select set_config('app.tenant_id', ${change.tenantId}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
    const [actor] = await tx.execute<{ role: string | null }>(
      sql`select r.name as role from organization_memberships m
        join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
        join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
        where m.tenant_id = ${change.tenantId} and m.user_id = ${actorId}`,
    );
    if (!actor) return { status: "forbidden" };
    if (change.kind === "languages") {
      if (actor.role !== "owner") return { status: "forbidden" };
      if (change.languages.length === 0 || !change.languages.every(isLocale) ||
          new Set(change.languages).size !== change.languages.length) return { status: "invalid" };
      const languages = sql.join(change.languages.map((language) => sql`${language}`), sql`, `);
      await tx.execute(sql`update organizations set target_languages = ARRAY[${languages}]::text[] where id = ${change.tenantId}`);
    } else if (change.kind === "invite") {
      if (actor.role !== "owner") return { status: "forbidden" };
      if (change.email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(change.email)) {
        return { status: "invalid" };
      }
      if (change.roleId) {
        if (!uuidPattern.test(change.roleId)) return { status: "invalid" };
        const [role] = await tx.execute(sql`select id from roles where tenant_id = ${change.tenantId} and id = ${change.roleId} and name is null`);
        if (!role) return { status: "invalid" };
      }
      const baseUrl = process.env.BETTER_AUTH_URL;
      if (!baseUrl) throw new Error("BETTER_AUTH_URL is required for invitation links.");
      const token = randomBytes(32).toString("base64url");
      const hash = createHash("sha256").update(token).digest("hex");
      const inviteUrl = new URL("/invite", baseUrl);
      inviteUrl.hash = `invite=${token}`;
      await tx.execute(sql`insert into invitations (tenant_id, email, role_id, token_hash, invited_by, expires_at)
        values (${change.tenantId}, ${change.email}, ${change.roleId}, ${hash}, ${actorId}, now() + interval '7 days')`);
      return { status: "success", invitationUrl: inviteUrl.toString() };
    } else if (change.kind === "role") {
      if (actor.role !== "owner") return { status: "forbidden" };
      const [target] = await tx.execute<{ role: string | null; role_id: string | null }>(
        sql`select r.name as role, r.id as role_id from organization_memberships m
          left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
          left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
          where m.tenant_id = ${change.tenantId} and m.user_id = ${change.userId}`,
      );
      if (!target || target.role === "owner") return { status: "forbidden" };
      if (target.role_id === change.roleId) return { status: "success" };
      if (change.roleId) {
        if (!uuidPattern.test(change.roleId)) return { status: "invalid" };
        const [role] = await tx.execute(sql`select id from roles where tenant_id = ${change.tenantId} and id = ${change.roleId} and name is null`);
        if (!role) return { status: "invalid" };
      }
      await tx.execute(sql`delete from user_roles where tenant_id = ${change.tenantId} and user_id = ${change.userId}`);
      if (change.roleId) await tx.execute(sql`insert into user_roles (tenant_id, user_id, role_id)
        values (${change.tenantId}, ${change.userId}, ${change.roleId})`);
    } else {
      if (!change.userId) return { status: "invalid" };
      const [target] = await tx.execute<{ role: string | null }>(
        sql`select r.name as role from organization_memberships m
          left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
          left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
          where m.tenant_id = ${change.tenantId} and m.user_id = ${change.userId}`,
      );
      if (!target || target.role === "owner" || actor.role !== "owner") {
        return { status: "forbidden" };
      }
      await tx.execute(sql`delete from organization_memberships where tenant_id = ${change.tenantId} and user_id = ${change.userId}`);
    }
    return { status: "success" };
  });
}
