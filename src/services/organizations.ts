import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isLocale, type Locale } from "@/src/lib/translations";
import { permissionKeys, type Permissions } from "@/src/lib/role-permissions";

type OrganizationSummary = { id: string; name: string };
export type CustomRole = Permissions & { id: string; en: string | null; fr: string | null };
type Member = { id: string; name: string; email: string; roleId: string | null; isOwner: boolean; roleEn: string | null; roleFr: string | null };
export type PendingInvitation = { id: string; email: string; createdAt: Date | null; expiresAt: Date; expired: boolean; copyable: boolean };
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
    ownerRoleId: string;
    ownerCount: number;
    permissions: Permissions;
    roles: CustomRole[];
    members: Member[];
    invitations: PendingInvitation[];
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
  status: "idle" | "success" | "invalid" | "forbidden" | "alreadyMember" | "invalidInvitation" | "error";
  invitationUrl?: string;
  invitationLinks?: { email: string; url: string }[];
  emailError?: boolean;
};

export type CreateOrganizationState =
  | { status: "idle" | "invalid" | "error" }
  | { status: "invalidLanguages" }
  | { status: "success"; organizationId: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invitationToken(id: string): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters.");
  return createHmac("sha256", secret).update("trails:invitation:v1:").update(id).digest("base64url");
}

function invitationUrl(token: string): string {
  const baseUrl = process.env.BETTER_AUTH_URL;
  if (!baseUrl) throw new Error("BETTER_AUTH_URL is required for invitation links.");
  const url = new URL("/invite", baseUrl);
  url.hash = `invite=${token}`;
  return url.toString();
}

function validOrganizationLanguages(languages: string[]): languages is Locale[] {
  return languages.length > 0 && languages.every(isLocale) && new Set(languages).size === languages.length;
}

export async function hasOrganization(userId: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    const rows = await tx.execute(sql`select 1 from organization_memberships where user_id = ${userId} limit 1`);
    return rows.length > 0;
  });
}

export async function createOrganization(userId: string, name: string, languages: string[]): Promise<CreateOrganizationState> {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 120) return { status: "invalid" };
  if (!validOrganizationLanguages(languages)) return { status: "invalidLanguages" };
  const organizationId = randomUUID();
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    await tx.execute(sql`select create_organization(${organizationId}::uuid, ${trimmed})`);
    await tx.execute(sql`select set_config('app.tenant_id', ${organizationId}, true)`);
    const values = sql.join(languages.map((language) => sql`${language}`), sql`, `);
    const updated = await tx.execute(sql`update organizations set target_languages = ARRAY[${values}]::text[]
      where id = ${organizationId} returning id`);
    if (updated.length !== 1) throw new Error("Created organization's languages could not be saved.");
    const names = await tx.execute<{ id: string; en: string }>(sql`
      insert into multilingual_texts (tenant_id, en, fr)
      values (${organizationId}, 'Administrator', 'Administrateur'), (${organizationId}, 'Staff', 'Personnel')
      returning id, en`);
    if (names.length !== 2 || !names.some((name) => name.en === "Administrator") ||
        !names.some((name) => name.en === "Staff")) throw new Error("Starter role names could not be created.");
    const columns = sql.join(permissionKeys.map((key) => sql`${sql.identifier(key)}`), sql`, `);
    for (const name of names) {
      const permissions = sql.join(permissionKeys.map((key) =>
        sql`${name.en === "Administrator" || !["roles_assign", "roles_manage", "members_manage"].includes(key)}`), sql`, `);
      const created = await tx.execute(sql`insert into roles (tenant_id, name_id, ${columns})
        values (${organizationId}, ${name.id}, ${permissions}) returning id`);
      if (created.length !== 1) throw new Error("Starter role could not be created.");
    }
  });
  return { status: "success", organizationId };
}

function invitationHash(value: string): string | null {
  let token = value.trim();
  if (token.includes("#invite=")) token = token.slice(token.indexOf("#invite=") + 8);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

export type InvitationDetails =
  | { status: "pending" | "expired" | "revoked" | "accepted"; organizationName: string }
  | { status: "invalid" | "error" };

export async function inspectInvitation(value: string): Promise<InvitationDetails> {
  const hash = invitationHash(value);
  if (!hash) return { status: "invalid" };
  const [row] = await getDb().execute<{ organization_name: string; status: "pending" | "expired" | "revoked" | "accepted" }>(
    sql`select * from inspect_organization_invitation(${hash})`,
  );
  return row ? { status: row.status, organizationName: row.organization_name } : { status: "invalid" };
}

export async function declineInvitation(userId: string, value: string): Promise<OrganizationActionState> {
  const hash = invitationHash(value);
  if (!hash) return { status: "invalidInvitation" };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    const [row] = await tx.execute<{ declined: boolean }>(sql`select decline_organization_invitation(${hash}) as declined`);
    return { status: row?.declined ? "success" : "invalidInvitation" };
  });
}

export async function acceptInvitation(userId: string, value: string): Promise<OrganizationActionState> {
  const hash = invitationHash(value);
  if (!hash) return { status: "invalidInvitation" };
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
    const [ownerRole] = await tx.execute<{ id: string; count: number }>(sql`
      select r.id, organization_owner_count(r.tenant_id)::int as count
      from roles r where r.tenant_id = ${organization.id} and r.name = 'owner'`);
    if (!ownerRole || ownerRole.count < 1) throw new Error("Organization owner role or assignment is missing.");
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
    const invitationRows = permissions.members_manage
      ? await tx.execute<Omit<PendingInvitation, "copyable"> & { tokenHash: string }>(sql`
        select id, email, token_hash as "tokenHash", created_at as "createdAt", expires_at as "expiresAt",
          expires_at <= now() as expired
        from invitations where tenant_id = ${organization.id}
          and accepted_at is null and revoked_at is null
        order by created_at desc nulls last, id`)
      : [];
    const invitations: PendingInvitation[] = invitationRows.map(({ tokenHash, ...invitation }) => ({
      ...invitation,
      copyable: createHash("sha256").update(invitationToken(invitation.id)).digest("hex") === tokenHash,
    }));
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
        ownerRoleId: ownerRole.id,
        ownerCount: ownerRole.count,
        permissions,
        roles: [...roles],
        members: [...members],
        invitations: [...invitations],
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
  | { kind: "revokeInvitation"; tenantId: string; invitationId: string }
  | { kind: "copyInvitation"; tenantId: string; invitationId: string }
  | { kind: "role"; tenantId: string; userId: string; roleId: string | null }
  | { kind: "remove"; tenantId: string; userId: string }
  | { kind: "languages"; tenantId: string; languages: Locale[] };

export async function changeOrganization(actorId: string, change: Mutation): Promise<OrganizationActionState> {
  if (!uuidPattern.test(change.tenantId)) return { status: "invalid" };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true)`);
    await tx.execute(sql`select set_config('app.tenant_id', ${change.tenantId}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
    const [actor] = await tx.execute<{ role: string | null; can_assign: boolean; can_manage_members: boolean }>(
      sql`select r.name as role, organization_can(m.tenant_id, 'roles_assign') as can_assign,
          organization_can(m.tenant_id, 'members_manage') as can_manage_members from organization_memberships m
        join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
        join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
        where m.tenant_id = ${change.tenantId} and m.user_id = ${actorId}`,
    );
    if (!actor) return { status: "forbidden" };
    if (change.kind === "languages") {
      if (actor.role !== "owner") return { status: "forbidden" };
      if (!validOrganizationLanguages(change.languages)) return { status: "invalid" };
      const languages = sql.join(change.languages.map((language) => sql`${language}`), sql`, `);
      await tx.execute(sql`update organizations set target_languages = ARRAY[${languages}]::text[] where id = ${change.tenantId}`);
    } else if (change.kind === "invite") {
      if (!actor.can_manage_members) return { status: "forbidden" };
      const emails = change.email.split(/[,;\n\r]+/).map((email) => email.trim()).filter(Boolean);
      if (!emails.length || emails.some((email) => {
        const atIndex = email.indexOf("@");
        const domain = email.slice(atIndex + 1);
        const dotIndex = domain.indexOf(".");
        return email.length > 254
          || !/^[^\s@]+@[^\s@]+$/.test(email)
          || dotIndex <= 0
          || dotIndex === domain.length - 1;
      })) {
        return { status: "invalid", emailError: true };
      }
      const uniqueEmails = [...new Map(emails.map((email) => [email.toLowerCase(), email])).values()];
      const emailValues = sql.join(uniqueEmails.map((email) => sql`${email.toLowerCase()}`), sql`, `);
      const [existingMember] = await tx.execute<{ exists: boolean }>(sql`
        select exists (
          select 1 from organization_memberships m
          join "user" u on u.id = m.user_id
          where m.tenant_id = ${change.tenantId} and lower(u.email) in (${emailValues})
        ) as exists`);
      if (existingMember?.exists) return { status: "alreadyMember" };
      if (change.roleId) {
        if (!actor.can_assign) return { status: "forbidden" };
        if (!uuidPattern.test(change.roleId)) return { status: "invalid" };
        const [role] = await tx.execute<{ allowed: boolean }>(sql`select organization_can_grant_permissions(r.tenant_id, to_jsonb(r)) as allowed
          from roles r where r.tenant_id = ${change.tenantId} and r.id = ${change.roleId} and r.name is null`);
        if (!role) return { status: "invalid" };
        if (!role.allowed) return { status: "forbidden" };
      }
      const invitations = uniqueEmails.map((email) => {
        const id = randomUUID();
        const token = invitationToken(id);
        return { id, email, hash: createHash("sha256").update(token).digest("hex"), url: invitationUrl(token) };
      });
      const values = sql.join(invitations.map(({ id, email, hash }) =>
        sql`(${id}, ${change.tenantId}, ${email}, ${change.roleId}, ${hash}, ${actorId}, now() + interval '7 days')`), sql`, `);
      await tx.execute(sql`insert into invitations (id, tenant_id, email, role_id, token_hash, invited_by, expires_at)
        values ${values}`);
      return { status: "success", invitationLinks: invitations.map(({ email, url }) => ({ email, url })) };
    } else if (change.kind === "copyInvitation") {
      if (!actor.can_manage_members) return { status: "forbidden" };
      if (!uuidPattern.test(change.invitationId)) return { status: "invalid" };
      const token = invitationToken(change.invitationId);
      const hash = createHash("sha256").update(token).digest("hex");
      const [invitation] = await tx.execute(sql`select id from invitations
        where tenant_id = ${change.tenantId} and id = ${change.invitationId} and token_hash = ${hash}
          and accepted_at is null and revoked_at is null and expires_at > now()`);
      if (!invitation) return { status: "invalidInvitation" };
      return { status: "success", invitationUrl: invitationUrl(token) };
    } else if (change.kind === "revokeInvitation") {
      if (!actor.can_manage_members) return { status: "forbidden" };
      if (!uuidPattern.test(change.invitationId)) return { status: "invalid" };
      const [result] = await tx.execute<{ revoked: boolean }>(sql`
        select revoke_organization_invitation(${change.tenantId}::uuid, ${change.invitationId}::uuid) as revoked`);
      if (!result?.revoked) return { status: "invalidInvitation" };
    } else if (change.kind === "role") {
      if (!actor.can_assign) return { status: "forbidden" };
      const [target] = await tx.execute<{ role: string | null; role_id: string | null }>(
        sql`select r.name as role, r.id as role_id from organization_memberships m
          left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
          left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
          where m.tenant_id = ${change.tenantId} and m.user_id = ${change.userId}`,
      );
      if (!target || (target.role === "owner" && actor.role !== "owner")) return { status: "forbidden" };
      if (target.role_id === change.roleId) return { status: "success" };
      if (target.role === "owner") {
        const [owners] = await tx.execute<{ count: number }>(sql`select organization_owner_count(${change.tenantId}::uuid)::int as count`);
        if (!owners || owners.count <= 1) return { status: "forbidden" };
      }
      if (change.roleId) {
        if (!uuidPattern.test(change.roleId)) return { status: "invalid" };
        const [role] = await tx.execute<{ allowed: boolean; name: string | null }>(sql`select r.name, organization_can_grant_permissions(r.tenant_id, to_jsonb(r)) as allowed
          from roles r where r.tenant_id = ${change.tenantId} and r.id = ${change.roleId}`);
        if (!role) return { status: "invalid" };
        if (role.name === "owner" && actor.role !== "owner") return { status: "invalid" };
        if (role.name === "owner" && change.userId === actorId) return { status: "forbidden" };
        if (!role.allowed) return { status: "forbidden" };
      }
      let changed;
      if (target.role_id && change.roleId) {
        changed = await tx.execute(sql`update user_roles set role_id = ${change.roleId}
          where tenant_id = ${change.tenantId} and user_id = ${change.userId} returning role_id`);
      } else if (change.roleId) {
        changed = await tx.execute(sql`insert into user_roles (tenant_id, user_id, role_id)
          values (${change.tenantId}, ${change.userId}, ${change.roleId}) returning role_id`);
      } else {
        changed = await tx.execute(sql`delete from user_roles where tenant_id = ${change.tenantId}
          and user_id = ${change.userId} returning role_id`);
      }
      if (changed.length !== 1) throw new Error("Member role could not be changed.");
    } else {
      if (!change.userId) return { status: "invalid" };
      const [target] = await tx.execute<{ role: string | null }>(
        sql`select r.name as role from organization_memberships m
          left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
          left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
          where m.tenant_id = ${change.tenantId} and m.user_id = ${change.userId}`,
      );
      if (!target || !actor.can_manage_members || (target.role === "owner" && actor.role !== "owner")) {
        return { status: "forbidden" };
      }
      if (target.role === "owner") {
        const [owners] = await tx.execute<{ count: number }>(sql`select organization_owner_count(${change.tenantId}::uuid)::int as count`);
        if (!owners || owners.count <= 1) return { status: "forbidden" };
      }
      const removed = await tx.execute(sql`delete from organization_memberships where tenant_id = ${change.tenantId} and user_id = ${change.userId} returning user_id`);
      if (removed.length !== 1) throw new Error("Member could not be removed.");
    }
    return { status: "success" };
  });
}
