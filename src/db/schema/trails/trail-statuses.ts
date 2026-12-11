import { sql } from "drizzle-orm";
import { foreignKey, index, pgPolicy, pgTable, unique, uuid } from "drizzle-orm/pg-core";
import { multilingualTexts } from "../multilingual-text.js";
import { organizations } from "../organizations.js";
import { tenantMembershipPolicy } from "../tenant-access.js";

export const trailStatuses = pgTable.withRLS(
  "trail_statuses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    nameId: uuid("name_id").notNull(),
  },
  (table) => [
    unique("trail_statuses_tenant_id_id_key").on(table.tenantId, table.id),
    unique("trail_statuses_name_id_key").on(table.nameId),
    foreignKey({
      columns: [table.tenantId, table.nameId],
      foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id],
      name: "trail_statuses_name_fkey",
    }).onDelete("restrict"),
    index("trail_statuses_name_id_idx").on(table.tenantId, table.nameId),
    pgPolicy("trail_statuses_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_statuses_read')`,
    }),
    pgPolicy("trail_statuses_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_statuses_create')`,
    }),
    pgPolicy("trail_statuses_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_statuses_update')`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_statuses_update')`,
    }),
    pgPolicy("trail_statuses_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_statuses_delete')`,
    }),
  ],
);
