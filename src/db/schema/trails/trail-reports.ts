import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organizations } from "../organizations.js";
import { trails } from "./trails.js";

export const trailReportPublicPermissions = pgTable.withRLS(
  "trail_report_public_permissions",
  {
    id: uuid("id").primaryKey().references(() => organizations.id, { onDelete: "cascade" }),
    create: boolean("create").notNull().default(true),
    read: boolean("read").notNull().default(false),
  },
  (table) => [
    pgPolicy("trail_report_public_permissions_select", {
      for: "select",
      using: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(${table.id}, 'public_permissions_manage')`,
    }),
    pgPolicy("trail_report_public_permissions_update", {
      for: "update",
      using: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(${table.id}, 'public_permissions_manage')`,
      withCheck: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can(${table.id}, 'public_permissions_manage')`,
    }),
  ],
);

export const trailReports = pgTable.withRLS(
  "trail_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    trailId: uuid("trail_id").notNull(),
    authorId: text("author_id"),
    text: text("text").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    unreliable: boolean("unreliable").notNull().default(false),
  },
  (table) => [
    foreignKey({ columns: [table.tenantId, table.trailId], foreignColumns: [trails.tenantId, trails.id], name: "trail_reports_trail_fkey" }).onDelete("cascade"),
    check("trail_reports_text_check", sql`char_length(${table.text}) <= 10000 AND ${table.text} ~ '[^[:space:]]'`),
    index("trail_reports_trail_observed_idx").on(table.tenantId, table.trailId, table.observedAt, table.id),
    pgPolicy("trail_reports_select", {
      for: "select",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND trail_report_can(${table.tenantId}, 'read')`,
    }),
    pgPolicy("trail_reports_insert", {
      for: "insert",
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND trail_report_can(${table.tenantId}, 'create')
        AND ${table.authorId} IS NOT DISTINCT FROM nullif(current_setting('app.user_id', true), '')
        AND ${table.observedAt} <= clock_timestamp() AND NOT ${table.unreliable}`,
    }),
    pgPolicy("trail_reports_update", {
      for: "update",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(${table.tenantId}, 'trail_reports_mark_unreliable')`,
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(${table.tenantId}, 'trail_reports_mark_unreliable')`,
    }),
  ],
);
