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
import { trailConditions } from "./trail-conditions.js";
import { trailStatuses } from "./trail-statuses.js";
import { organizations } from "../organizations.js";
import { scheduledActions } from "./scheduled-actions.js";
import { tenantMembershipPolicy } from "../tenant-access.js";
import { trails } from "../trails/trails.js";

export const reports = pgTable.withRLS(
  "reports",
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
    unique("reports_tenant_id_id_key").on(table.tenantId, table.id),
    foreignKey({
      columns: [table.tenantId, table.trailId],
      foreignColumns: [trails.tenantId, trails.id],
      name: "reports_trail_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.actionId, table.trailId],
      foreignColumns: [
        scheduledActions.tenantId,
        scheduledActions.id,
        scheduledActions.trailId,
      ],
      name: "reports_action_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.statusId],
      foreignColumns: [trailStatuses.tenantId, trailStatuses.id],
      name: "reports_status_fkey",
    }).onDelete("restrict"),
    index("reports_trail_effective_at_idx").on(
      table.tenantId,
      table.trailId,
      table.effectiveAt,
    ),
    index("reports_status_id_idx").on(table.tenantId, table.statusId),
    index("reports_author_id_idx").on(table.tenantId, table.authorId),
    pgPolicy("reports_select", {
      for: "select",
      using: tenantMembershipPolicy(table.tenantId),
    }),
    pgPolicy("reports_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'reports_create')
        AND ${table.authorId} = nullif(current_setting('app.user_id', true), '')
        AND ${table.effectiveAt} <= clock_timestamp()
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NOT NULL
          AND a.effective_at = ${table.effectiveAt})`,
    }),
    pgPolicy("reports_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'reports_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NULL AND a.effective_at > now())`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'reports_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NULL AND a.effective_at > now())`,
    }),
    pgPolicy("reports_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'reports_delete')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = ${table.tenantId}
          AND a.id = ${table.actionId} AND a.applied_at IS NULL AND a.effective_at > now())`,
    }),
  ],
);

export const reportConditions = pgTable.withRLS(
  "report_conditions",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    reportId: uuid("report_id").notNull(),
    conditionId: uuid("condition_id").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.tenantId, table.reportId, table.conditionId],
    }),
    foreignKey({
      columns: [table.tenantId, table.reportId],
      foreignColumns: [reports.tenantId, reports.id],
      name: "report_conditions_report_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.conditionId],
      foreignColumns: [trailConditions.tenantId, trailConditions.id],
      name: "report_conditions_condition_fkey",
    }).onDelete("restrict"),
    index("report_conditions_condition_id_idx").on(
      table.tenantId,
      table.conditionId,
    ),
    pgPolicy("report_conditions_select", {
      for: "select",
      using: tenantMembershipPolicy(table.tenantId),
    }),
    pgPolicy("report_conditions_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND (
        (organization_can(${table.tenantId}, 'reports_create') AND
          EXISTS (SELECT 1 FROM reports r JOIN scheduled_actions a
            ON a.tenant_id = r.tenant_id AND a.id = r.action_id
            WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.reportId}
            AND r.author_id = nullif(current_setting('app.user_id', true), '')
            AND r.created_at = transaction_timestamp() AND a.created_at = transaction_timestamp()))
        OR (organization_can(${table.tenantId}, 'reports_update') AND
          EXISTS (SELECT 1 FROM reports r JOIN scheduled_actions a
            ON a.tenant_id = r.tenant_id AND a.id = r.action_id
            WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.reportId}
            AND a.applied_at IS NULL AND a.effective_at > now()))
      )`,
    }),
    pgPolicy("report_conditions_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'reports_update')
        AND EXISTS (SELECT 1 FROM reports r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
          WHERE r.tenant_id = ${table.tenantId} AND r.id = ${table.reportId}
          AND a.applied_at IS NULL AND a.effective_at > now())`,
    }),
  ],
);
