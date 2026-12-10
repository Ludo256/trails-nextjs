import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/src/db";
import { isLocale, type Locale } from "@/src/lib/translations";
import { permissionKeys, type Permissions } from "@/src/lib/role-permissions";
import { isForeignKeyViolation } from "@/src/lib/database-errors";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type RoleActionState = { status: "idle" | "success" | "invalid" | "forbidden" | "conflict" | "error" };
type Change =
  | { kind: "save"; tenantId: string; id: string | null; en: string; fr: string; permissions: Permissions }
  | { kind: "delete"; tenantId: string; id: string };

export async function changeCustomRole(actorId: string, change: Change): Promise<RoleActionState> {
  if (!uuidPattern.test(change.tenantId) || (change.id !== null && !uuidPattern.test(change.id))) return { status: "invalid" };
  try {
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${actorId}, true), set_config('app.tenant_id', ${change.tenantId}, true)`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${change.tenantId}, 0))`);
      const [organization] = await tx.execute<{ target_languages: string[]; allowed: boolean }>(sql`
        select o.target_languages, organization_can(o.id, 'roles_manage') as allowed
        from organizations o where o.id = ${change.tenantId}`);
      if (!organization?.allowed) return { status: "forbidden" };
      if (!organization.target_languages.every(isLocale)) throw new Error("Organization languages are invalid.");
      if (change.kind === "delete") {
        await tx.execute(sql`delete from invitations where tenant_id = ${change.tenantId}
          and role_id = ${change.id} and (accepted_at is not null or expires_at <= now())`);
        const [deleted] = await tx.execute<{ name_id: string }>(sql`
          delete from roles where tenant_id = ${change.tenantId} and id = ${change.id} and name is null returning name_id`);
        if (!deleted) return { status: "conflict" };
        const names = await tx.execute(sql`delete from multilingual_texts where tenant_id = ${change.tenantId} and id = ${deleted.name_id} returning id`);
        if (!names.length) throw new Error("Role name could not be removed.");
        return { status: "success" };
      }
      const names: Record<Locale, string> = { en: change.en.trim(), fr: change.fr.trim() };
      if (names.en.length > 120 || names.fr.length > 120 ||
          organization.target_languages.some((language) => !names[language])) return { status: "invalid" };
      const requested = sql.join(permissionKeys.map((key) => sql`${key}::text, ${change.permissions[key]}::boolean`), sql`, `);
      const [grantable] = await tx.execute<{ allowed: boolean }>(sql`
        select organization_can_grant_permissions(${change.tenantId}::uuid, jsonb_build_object(${requested})) as allowed`);
      if (!grantable?.allowed) return { status: "forbidden" };
      if (change.id) {
        const [editable] = await tx.execute<{ allowed: boolean }>(sql`
          select organization_role_edit_allowed(${change.tenantId}::uuid, ${change.id}::uuid, jsonb_build_object(${requested})) as allowed`);
        if (!editable?.allowed) return { status: "forbidden" };
      }
      const updates = sql.join(permissionKeys.map((key) => sql`${sql.identifier(key)} = ${change.permissions[key]}`), sql`, `);
      if (change.id) {
        const [role] = await tx.execute<{ name_id: string }>(sql`
          select name_id from roles where tenant_id = ${change.tenantId} and id = ${change.id} and name is null`);
        if (!role) return { status: "conflict" };
        await tx.execute(sql`update multilingual_texts set en = ${names.en || null}, fr = ${names.fr || null}
          where tenant_id = ${change.tenantId} and id = ${role.name_id}`);
        const updated = await tx.execute(sql`update roles set ${updates} where tenant_id = ${change.tenantId} and id = ${change.id} and name is null returning id`);
        if (!updated.length) throw new Error("Role could not be updated.");
      } else {
        const [name] = await tx.execute<{ id: string }>(sql`
          insert into multilingual_texts (tenant_id, en, fr) values (${change.tenantId}, ${names.en || null}, ${names.fr || null}) returning id`);
        if (!name) throw new Error("Role name could not be created.");
        const columns = sql.join(permissionKeys.map((key) => sql`${sql.identifier(key)}`), sql`, `);
        const values = sql.join(permissionKeys.map((key) => sql`${change.permissions[key]}`), sql`, `);
        const created = await tx.execute(sql`insert into roles (tenant_id, name_id, ${columns}) values (${change.tenantId}, ${name.id}, ${values}) returning id`);
        if (!created.length) throw new Error("Role could not be created.");
      }
      return { status: "success" };
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) return { status: "conflict" };
    throw error;
  }
}
