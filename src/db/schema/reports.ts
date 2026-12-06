import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { createdAt, updatedAt } from "./common.js";
import { conditions, statuses } from "./conditions.js";
import { organizations } from "./organizations.js";
import { scheduledActions } from "./scheduled-actions.js";
import { tenantPolicy } from "./tenant-access.js";
import { trails } from "./trails.js";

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
      foreignColumns: [statuses.tenantId, statuses.id],
      name: "reports_status_fkey",
    }).onDelete("restrict"),
    index("reports_trail_effective_at_idx").on(
      table.tenantId,
      table.trailId,
      table.effectiveAt,
    ),
    index("reports_status_id_idx").on(table.tenantId, table.statusId),
    index("reports_author_id_idx").on(table.tenantId, table.authorId),
    tenantPolicy("reports", table.tenantId),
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
      foreignColumns: [conditions.tenantId, conditions.id],
      name: "report_conditions_condition_fkey",
    }).onDelete("restrict"),
    index("report_conditions_condition_id_idx").on(
      table.tenantId,
      table.conditionId,
    ),
    tenantPolicy("report_conditions", table.tenantId),
  ],
);
