import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "../auth.js";
import { createdAt, updatedAt } from "../common.js";
import { trailConditionTags } from "./trail-condition-tags.js";
import { trailStatuses } from "./trail-statuses.js";
import { organizations } from "../organizations.js";
import { scheduledActions } from "./scheduled-actions.js";
import { tenantMembershipPolicy } from "../tenant-access.js";
import { trails } from "./trails.js";

export const trailConditionUpdates = pgTable.withRLS(
  "trail_condition_updates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    trailId: uuid("trail_id").notNull(),
    actionId: uuid("action_id").notNull().unique(),
    statusId: uuid("status_id").notNull(),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    description: text("description"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("trail_condition_updates_tenant_id_id_key").on(table.tenantId, table.id),
    foreignKey({
      columns: [table.tenantId, table.trailId],
      foreignColumns: [trails.tenantId, trails.id],
      name: "trail_condition_updates_trail_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.actionId, table.trailId],
      foreignColumns: [
        scheduledActions.tenantId,
        scheduledActions.id,
        scheduledActions.trailId,
      ],
      name: "trail_condition_updates_action_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.statusId],
      foreignColumns: [trailStatuses.tenantId, trailStatuses.id],
      name: "trail_condition_updates_status_fkey",
    }).onDelete("restrict"),
    index("trail_condition_updates_trail_effective_at_idx").on(
      table.tenantId,
      table.trailId,
      table.effectiveAt,
    ),
    index("trail_condition_updates_status_id_idx").on(table.tenantId, table.statusId),
    index("trail_condition_updates_author_id_idx").on(table.tenantId, table.authorId),
    pgPolicy("trail_condition_updates_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_read')`,
    }),
    pgPolicy("trail_condition_updates_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_create')
        AND ${table.authorId} = nullif(current_setting('app.user_id', true), '')
        AND ${table.effectiveAt} <= clock_timestamp()
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NOT NULL
          AND a.effective_at = ${table.effectiveAt})`,
    }),
    pgPolicy("trail_condition_updates_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NULL AND a.effective_at > now())`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NULL AND a.effective_at > now())`,
    }),
    pgPolicy("trail_condition_updates_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_delete')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NULL AND a.effective_at > now())`,
    }),
  ],
);

export const trailConditionUpdateTags = pgTable.withRLS(
  "trail_condition_update_tags",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    conditionUpdateId: uuid("condition_update_id").notNull(),
    conditionTagId: uuid("condition_tag_id").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.tenantId, table.conditionUpdateId, table.conditionTagId],
    }),
    foreignKey({
      columns: [table.tenantId, table.conditionUpdateId],
      foreignColumns: [trailConditionUpdates.tenantId, trailConditionUpdates.id],
      name: "trail_condition_update_tags_update_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.conditionTagId],
      foreignColumns: [trailConditionTags.tenantId, trailConditionTags.id],
      name: "trail_condition_update_tags_tag_fkey",
    }).onDelete("restrict"),
    index("trail_condition_update_tags_tag_id_idx").on(
      table.tenantId,
      table.conditionTagId,
    ),
    pgPolicy("trail_condition_update_tags_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_read')`,
    }),
    pgPolicy("trail_condition_update_tags_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND (
        (organization_can(${table.tenantId}, 'trail_condition_updates_create') AND
          EXISTS (SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
            ON a.tenant_id = r.tenant_id AND a.id = r.action_id
            WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.conditionUpdateId}
            AND r.author_id = nullif(current_setting('app.user_id', true), '')
            AND r.created_at = transaction_timestamp() AND a.created_at = transaction_timestamp()))
        OR (organization_can(${table.tenantId}, 'trail_condition_updates_update') AND
          EXISTS (SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
            ON a.tenant_id = r.tenant_id AND a.id = r.action_id
            WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.conditionUpdateId}
            AND a.applied_at IS NULL AND a.effective_at > now()))
      )`,
    }),
    pgPolicy("trail_condition_update_tags_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
          WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.conditionUpdateId}
          AND a.applied_at IS NULL AND a.effective_at > now())`,
    }),
  ],
);
