import { sql } from "drizzle-orm";
import { foreignKey, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { roles } from "./roles.js";
import { user } from "./auth.js";

export const invitations = pgTable.withRLS(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    roleId: uuid("role_id"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: text("invited_by").notNull().references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.roleId],
      foreignColumns: [roles.tenantId, roles.id],
      name: "invitations_role_fkey",
    }).onDelete("restrict"),
    pgPolicy("invitations_insert", {
      for: "insert",
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND ${table.invitedBy} = nullif(current_setting('app.user_id', true), '')
        AND organization_can(${table.tenantId}, 'members_manage')
        AND (${table.roleId} IS NULL OR (organization_can(${table.tenantId}, 'roles_assign') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.roleId} AND r.name IS NULL AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r)))))`,
    }),
    pgPolicy("invitations_select", {
      for: "select",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND (organization_can(${table.tenantId}, 'members_manage') OR organization_can(${table.tenantId}, 'roles_manage'))`,
    }),
    pgPolicy("invitations_delete", {
      for: "delete",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.tenantId}, 'roles_manage') AND (${table.acceptedAt} IS NOT NULL OR ${table.expiresAt} <= now())`,
    }),
  ],
);
