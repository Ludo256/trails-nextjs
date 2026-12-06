import {
  check,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizationMemberships, organizations } from "./organizations.js";
import { user } from "./auth.js";

export const roles = pgTable.withRLS(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
  },
  (table) => [
    unique("roles_tenant_id_id_key").on(table.tenantId, table.id),
    unique("roles_tenant_name_key").on(table.tenantId, table.name),
    check(
      "roles_name_check",
      sql`${table.name} IN ('owner', 'admin', 'staff')`,
    ),
    pgPolicy("roles_select", {
      for: "select",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(${table.tenantId})`,
    }),
  ],
);

export const userRoles = pgTable.withRLS(
  "user_roles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    roleId: uuid("role_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.userId, table.roleId] }),
    unique("user_roles_tenant_user_key").on(table.tenantId, table.userId),
    foreignKey({
      columns: [table.tenantId, table.userId],
      foreignColumns: [
        organizationMemberships.tenantId,
        organizationMemberships.userId,
      ],
      name: "user_roles_membership_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.roleId],
      foreignColumns: [roles.tenantId, roles.id],
      name: "user_roles_role_fkey",
    }).onDelete("cascade"),
    index("user_roles_role_id_idx").on(table.tenantId, table.roleId),
    pgPolicy("user_roles_select", {
      for: "select",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(${table.tenantId})`,
    }),
    pgPolicy("user_roles_insert", {
      for: "insert",
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.roleId}
          AND (organization_actor_role(${table.tenantId}) = 'owner' AND r.name IN ('admin', 'staff')
            OR organization_actor_role(${table.tenantId}) = 'admin' AND r.name = 'staff'))`,
    }),
    pgPolicy("user_roles_delete", {
      for: "delete",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND (organization_actor_role(${table.tenantId}) = 'owner' AND organization_user_role(${table.tenantId}, ${table.userId}) IN ('admin', 'staff')
          OR organization_actor_role(${table.tenantId}) = 'admin' AND organization_user_role(${table.tenantId}, ${table.userId}) = 'staff')`,
    }),
  ],
);
