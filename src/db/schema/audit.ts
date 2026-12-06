import { sql } from "drizzle-orm";
import { bigint, check, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export type AuditChanges = Record<
  string,
  { before?: unknown; after?: unknown }
>;

export const dataAuditEvents = pgTable(
  "data_audit_events",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
    actorId: text("actor_id"),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    operation: text("operation").notNull(),
    changes: jsonb("changes").$type<AuditChanges>().notNull(),
  },
  (table) => [
    index("data_audit_events_entity_idx").on(table.entityType, table.entityId, table.id),
    index("data_audit_events_actor_idx").on(table.actorId, table.occurredAt),
    check("data_audit_events_operation_check", sql`${table.operation} IN ('create', 'update', 'delete')`),
    check("data_audit_events_changes_check", sql`jsonb_typeof(${table.changes}) = 'object'`),
  ],
);

export const authenticationAuditEvents = pgTable(
  "authentication_audit_events",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
    event: text("event").notNull(),
    outcome: text("outcome").notNull(),
    actorId: text("actor_id"),
    identifier: text("identifier"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    country: text("country"),
    statusCode: bigint("status_code", { mode: "number" }),
  },
  (table) => [
    index("authentication_audit_events_actor_idx").on(table.actorId, table.occurredAt),
    index("authentication_audit_events_ip_idx").on(table.ipAddress, table.occurredAt),
    index("authentication_audit_events_time_idx").on(table.occurredAt),
    check("authentication_audit_events_event_check", sql`${table.event} IN (
      'sign_up', 'sign_in', 'sign_out', 'change_password', 'verify_password',
      'request_password_reset', 'reset_password', 'revoke_session', 'revoke_sessions',
      'revoke_other_sessions'
    )`),
    check("authentication_audit_events_outcome_check", sql`${table.outcome} IN ('success', 'failure', 'error')`),
  ],
);
