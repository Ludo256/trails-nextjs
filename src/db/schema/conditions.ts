import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { multilingualTexts } from "./multilingual-text.js";
import { organizations } from "./organizations.js";
import { tenantMembershipPolicy } from "./tenant-access.js";

export const statuses = pgTable.withRLS(
  "statuses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    nameId: uuid("name_id").notNull(),
  },
  (table) => [
    unique("statuses_tenant_id_id_key").on(table.tenantId, table.id),
    unique("statuses_name_id_key").on(table.nameId),
    foreignKey({
      columns: [table.tenantId, table.nameId],
      foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id],
      name: "statuses_name_fkey",
    }).onDelete("restrict"),
    index("statuses_name_id_idx").on(table.tenantId, table.nameId),
    pgPolicy("statuses_select", {
      for: "select",
      using: tenantMembershipPolicy(table.tenantId),
    }),
    pgPolicy("statuses_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
    pgPolicy("statuses_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
    pgPolicy("statuses_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
  ],
);

export const conditions = pgTable.withRLS(
  "conditions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    nameId: uuid("name_id").notNull(),
  },
  (table) => [
    unique("conditions_tenant_id_id_key").on(table.tenantId, table.id),
    unique("conditions_name_id_key").on(table.nameId),
    foreignKey({
      columns: [table.tenantId, table.nameId],
      foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id],
      name: "conditions_name_fkey",
    }).onDelete("restrict"),
    index("conditions_name_id_idx").on(table.tenantId, table.nameId),
    pgPolicy("conditions_select", {
      for: "select",
      using: tenantMembershipPolicy(table.tenantId),
    }),
    pgPolicy("conditions_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
    pgPolicy("conditions_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
    pgPolicy("conditions_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
  ],
);
