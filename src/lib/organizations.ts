import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isLocale, type Locale } from "./translations";

type Role = "owner" | "admin" | "staff";
type OrganizationSummary = { id: string; name: string };
type Member = { id: string; name: string; email: string; role: Role | null };
export type OrganizationView = {
  organizations: OrganizationSummary[];
  selected: (OrganizationSummary & { languages: Locale[]; role: Role | null; members: Member[] }) | null;
  invalidSelection: boolean;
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

export async function getOrganizationView(userId: string, selectedId?: string): Promise<OrganizationView> {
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
    const [details] = await tx.execute<{ target_languages: string[]; role: Role | null }>(
      sql`select o.target_languages, r.name as role
        from organizations o
        join organization_memberships m on m.tenant_id = o.id and m.user_id = ${userId}
        left join user_roles ur on ur.tenant_id = o.id and ur.user_id = ${userId}
        left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
        where o.id = ${organization.id}`,
    );
    if (!details) return { organizations: [], selected: null, invalidSelection: true };
    if (!details.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");
    const members = await tx.execute<Member>(
      sql`select u.id, u.name, u.email, r.name as role
        from organization_memberships m
        join "user" u on u.id = m.user_id
        left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
        left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
        where m.tenant_id = ${organization.id}
        order by u.name, u.id`,
    );
    return {
      organizations,
      selected: { ...organization, languages: details.target_languages, role: details.role, members: [...members] },
      invalidSelection: false,
    };
  });
}

type Mutation =
  | { kind: "invite"; tenantId: string; email: string; role: "admin" | "staff" }
  | { kind: "remove"; tenantId: string; userId: string }
  | { kind: "languages"; tenantId: string; languages: Locale[] };

export async function changeOrganization(actorId: string, change: Mutation): Promise<OrganizationActionState> {
  if (!uuidPattern.test(change.tenantId)) return { status: "invalid" };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${actorId}, true)`);
    await tx.execute(sql`select set_config('app.tenant_id', ${change.tenantId}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
    const [actor] = await tx.execute<{ role: Role }>(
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
      if (actor.role !== "owner" && (actor.role !== "admin" || change.role !== "staff")) {
        return { status: "forbidden" };
      }
      if (!["admin", "staff"].includes(change.role) || change.email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(change.email)) {
        return { status: "invalid" };
      }
      const [role] = await tx.execute<{ id: string }>(
        sql`select id from roles where tenant_id = ${change.tenantId} and name = ${change.role}`,
      );
      if (!role) throw new Error("Organization role is missing.");
      const baseUrl = process.env.BETTER_AUTH_URL;
      if (!baseUrl) throw new Error("BETTER_AUTH_URL is required for invitation links.");
      const token = randomBytes(32).toString("base64url");
      const hash = createHash("sha256").update(token).digest("hex");
      const inviteUrl = new URL("/invite", baseUrl);
      inviteUrl.hash = `invite=${token}`;
      await tx.execute(sql`insert into invitations (tenant_id, email, role_id, token_hash, invited_by, expires_at)
        values (${change.tenantId}, ${change.email}, ${role.id}, ${hash}, ${actorId}, now() + interval '7 days')`);
      return { status: "success", invitationUrl: inviteUrl.toString() };
    } else {
      if (!change.userId) return { status: "invalid" };
      const [target] = await tx.execute<{ role: Role | null }>(
        sql`select r.name as role from organization_memberships m
          left join user_roles ur on ur.tenant_id = m.tenant_id and ur.user_id = m.user_id
          left join roles r on r.tenant_id = ur.tenant_id and r.id = ur.role_id
          where m.tenant_id = ${change.tenantId} and m.user_id = ${change.userId}`,
      );
      if (!target || target.role === "owner" ||
          (actor.role !== "owner" && (actor.role !== "admin" || target.role !== "staff"))) {
        return { status: "forbidden" };
      }
      await tx.execute(sql`delete from organization_memberships where tenant_id = ${change.tenantId} and user_id = ${change.userId}`);
    }
    return { status: "success" };
  });
}
