import { foreignKey, index, pgTable, unique, uuid } from "drizzle-orm/pg-core";
import { multilingualTexts } from "./multilingual-text.js";
import { organizations } from "./organizations.js";
import { tenantPolicy } from "./tenant-access.js";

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
    foreignKey({
      columns: [table.tenantId, table.nameId],
      foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id],
      name: "statuses_name_fkey",
    }).onDelete("restrict"),
    index("statuses_name_id_idx").on(table.tenantId, table.nameId),
    tenantPolicy("statuses", table.tenantId),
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
    foreignKey({
      columns: [table.tenantId, table.nameId],
      foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id],
      name: "conditions_name_fkey",
    }).onDelete("restrict"),
    index("conditions_name_id_idx").on(table.tenantId, table.nameId),
    tenantPolicy("conditions", table.tenantId),
  ],
);
