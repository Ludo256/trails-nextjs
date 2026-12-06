import { sql } from "drizzle-orm";
import { pgPolicy, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { tenantMembershipPolicy } from "./tenant-access.js";

export const multilingualTexts = pgTable.withRLS(
  "multilingual_texts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    en: text("en"),
    fr: text("fr"),
  },
  (table) => [
    unique("multilingual_texts_tenant_id_id_key").on(table.tenantId, table.id),
    pgPolicy("multilingual_texts_select", { for: "select", using: tenantMembershipPolicy(table.tenantId) }),
    pgPolicy("multilingual_texts_insert", { for: "insert", withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')` }),
    pgPolicy("multilingual_texts_update", { for: "update", using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`, withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')` }),
    pgPolicy("multilingual_texts_delete", { for: "delete", using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')` }),
  ],
);
