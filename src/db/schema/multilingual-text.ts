import { pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { tenantPolicy } from "./tenant-access.js";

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
    tenantPolicy("multilingual_texts", table.tenantId),
  ],
);
