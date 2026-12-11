import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { multilingualTexts } from "../multilingual-text.js";
import { organizations } from "../organizations.js";
import { tenantMembershipPolicy } from "../tenant-access.js";

export const trailConditionTags = pgTable.withRLS(
  "trail_condition_tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    nameId: uuid("name_id").notNull(),
  },
  (table) => [
    unique("trail_condition_tags_tenant_id_id_key").on(table.tenantId, table.id),
    unique("trail_condition_tags_name_id_key").on(table.nameId),
    foreignKey({
      columns: [table.tenantId, table.nameId],
      foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id],
      name: "trail_condition_tags_name_fkey",
    }).onDelete("restrict"),
    index("trail_condition_tags_name_id_idx").on(table.tenantId, table.nameId),
    pgPolicy("trail_condition_tags_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_tags_read')`,
    }),
    pgPolicy("trail_condition_tags_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_tags_create')`,
    }),
    pgPolicy("trail_condition_tags_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_tags_update')`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_tags_update')`,
    }),
    pgPolicy("trail_condition_tags_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trail_condition_tags_delete')`,
    }),
  ],
);
