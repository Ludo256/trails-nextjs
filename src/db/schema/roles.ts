import {
  check,
  boolean,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizationMemberships, organizations } from "./organizations.js";
import { user } from "./auth.js";
import { multilingualTexts } from "./multilingual-text.js";

export const roles = pgTable.withRLS(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name"),
    nameId: uuid("name_id").unique(),
    trailsRead: boolean("trails_read").notNull().default(false),
    trailsCreate: boolean("trails_create").notNull().default(false),
    trailsUpdate: boolean("trails_update").notNull().default(false),
    trailsDelete: boolean("trails_delete").notNull().default(false),
    trailConditionUpdatesRead: boolean("trail_condition_updates_read").notNull().default(false),
    trailConditionUpdatesCreate: boolean("trail_condition_updates_create").notNull().default(false),
    trailConditionUpdatesUpdate: boolean("trail_condition_updates_update").notNull().default(false),
    trailConditionUpdatesDelete: boolean("trail_condition_updates_delete").notNull().default(false),
    trailStatusesRead: boolean("trail_statuses_read").notNull().default(false),
    trailStatusesCreate: boolean("trail_statuses_create").notNull().default(false),
    trailStatusesUpdate: boolean("trail_statuses_update").notNull().default(false),
    trailStatusesDelete: boolean("trail_statuses_delete").notNull().default(false),
    trailConditionTagsRead: boolean("trail_condition_tags_read").notNull().default(false),
    trailConditionTagsCreate: boolean("trail_condition_tags_create").notNull().default(false),
    trailConditionTagsUpdate: boolean("trail_condition_tags_update").notNull().default(false),
    trailConditionTagsDelete: boolean("trail_condition_tags_delete").notNull().default(false),
    displaysRead: boolean("displays_read").notNull().default(false),
    displaysCreate: boolean("displays_create").notNull().default(false),
    displaysUpdate: boolean("displays_update").notNull().default(false),
    displaysDelete: boolean("displays_delete").notNull().default(false),
    rolesAssign: boolean("roles_assign").notNull().default(false),
    rolesManage: boolean("roles_manage").notNull().default(false),
    membersManage: boolean("members_manage").notNull().default(false),
    trailReportsCreate: boolean("trail_reports_create").notNull().default(false),
    trailReportsRead: boolean("trail_reports_read").notNull().default(false),
    trailReportsMarkUnreliable: boolean("trail_reports_mark_unreliable").notNull().default(false),
    publicPermissionsManage: boolean("public_permissions_manage").notNull().default(false),
  },
  (table) => [
    unique("roles_tenant_id_id_key").on(table.tenantId, table.id),
    uniqueIndex("roles_one_owner_per_tenant").on(table.tenantId).where(sql`${table.name} = 'owner'`),
    check(
      "roles_owner_or_custom_check",
      sql`(${table.name} IS NOT DISTINCT FROM 'owner' AND ${table.nameId} IS NULL)
        OR (${table.name} IS NULL AND ${table.nameId} IS NOT NULL)`,
    ),
    foreignKey({ columns: [table.tenantId, table.nameId], foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id], name: "roles_name_fkey" }).onDelete("restrict"),
    pgPolicy("roles_select", {
      for: "select",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(${table.tenantId})`,
    }),
    ...(["insert", "update", "delete"] as const).map((operation) => {
      const owner = sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.tenantId}, 'roles_manage') AND ${table.name} IS NULL`;
      return pgPolicy(`roles_${operation}`, {
        for: operation,
        ...(operation !== "insert" && { using: owner }),
        ...(operation !== "delete" && { withCheck: operation === "update"
          ? sql`${owner} AND organization_can_grant_permissions(${table.tenantId}, to_jsonb(roles))
            AND organization_role_edit_allowed(${table.tenantId}, ${table.id}, to_jsonb(roles))`
          : sql`${owner} AND organization_can_grant_permissions(${table.tenantId}, to_jsonb(roles))` }),
      });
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
    }).onDelete("restrict"),
    index("user_roles_role_id_idx").on(table.tenantId, table.roleId),
    pgPolicy("user_roles_select", {
      for: "select",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(${table.tenantId})`,
    }),
    pgPolicy("user_roles_insert", {
      for: "insert",
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.tenantId}, 'roles_assign')
        AND ${table.userId} <> nullif(current_setting('app.user_id', true), '')
        AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.roleId}
          AND (r.name IS NULL OR organization_actor_role(${table.tenantId}) = 'owner')
          AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r)))`,
    }),
    pgPolicy("user_roles_delete", {
      for: "delete",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.tenantId}, 'roles_assign')
        AND (organization_user_role(${table.tenantId}, ${table.userId}) IS DISTINCT FROM 'owner'
          OR organization_actor_role(${table.tenantId}) = 'owner')`,
    }),
    pgPolicy("user_roles_update", {
      for: "update",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.tenantId}, 'roles_assign')
        AND (organization_user_role(${table.tenantId}, ${table.userId}) IS DISTINCT FROM 'owner'
          OR organization_actor_role(${table.tenantId}) = 'owner')`,
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.tenantId}, 'roles_assign')
        AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.roleId}
          AND (r.name IS NULL OR (organization_actor_role(${table.tenantId}) = 'owner'
            AND (${table.userId} <> nullif(current_setting('app.user_id', true), '')
              OR organization_user_role(${table.tenantId}, ${table.userId}) = 'owner')))
          AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r)))`,
    }),
  ],
);
