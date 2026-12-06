import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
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
import { createdAt } from "./common.js";
import { conditions, statuses } from "./conditions.js";
import { organizations } from "./organizations.js";
import { tenantPolicy } from "./tenant-access.js";
import { trails } from "./trails.js";

export const scheduledActions = pgTable.withRLS(
  "scheduled_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "bigint" })
      .generatedAlwaysAsIdentity()
      .notNull()
      .unique(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    trailId: uuid("trail_id").notNull(),
    statusId: uuid("status_id"),
    resetConditions: boolean("reset_conditions").notNull().default(false),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    description: text("description"),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (table) => [
    unique("scheduled_actions_tenant_id_id_key").on(table.tenantId, table.id),
    unique("scheduled_actions_tenant_id_id_trail_id_key").on(
      table.tenantId,
      table.id,
      table.trailId,
    ),
    foreignKey({
      columns: [table.tenantId, table.trailId],
      foreignColumns: [trails.tenantId, trails.id],
      name: "scheduled_actions_trail_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.statusId],
      foreignColumns: [statuses.tenantId, statuses.id],
      name: "scheduled_actions_status_fkey",
    }).onDelete("restrict"),
    index("scheduled_actions_due_idx").on(
      table.tenantId,
      table.appliedAt,
      table.effectiveAt,
    ),
    index("scheduled_actions_trail_order_idx").on(
      table.tenantId,
      table.trailId,
      table.effectiveAt,
      table.sequence,
    ),
    index("scheduled_actions_status_id_idx").on(table.tenantId, table.statusId),
    index("scheduled_actions_author_id_idx").on(table.tenantId, table.authorId),
    tenantPolicy("scheduled_actions", table.tenantId),
  ],
);

export const scheduledActionConditions = pgTable.withRLS(
  "scheduled_action_conditions",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    actionId: uuid("action_id").notNull(),
    conditionId: uuid("condition_id").notNull(),
    operation: text("operation").$type<"add" | "remove">().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.tenantId, table.actionId, table.conditionId],
    }),
    check(
      "scheduled_action_conditions_operation_check",
      sql`${table.operation} IN ('add', 'remove')`,
    ),
    foreignKey({
      columns: [table.tenantId, table.actionId],
      foreignColumns: [scheduledActions.tenantId, scheduledActions.id],
      name: "scheduled_action_conditions_action_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.conditionId],
      foreignColumns: [conditions.tenantId, conditions.id],
      name: "scheduled_action_conditions_condition_fkey",
    }).onDelete("restrict"),
    index("scheduled_action_conditions_condition_id_idx").on(
      table.tenantId,
      table.conditionId,
    ),
    tenantPolicy("scheduled_action_conditions", table.tenantId),
  ],
);
