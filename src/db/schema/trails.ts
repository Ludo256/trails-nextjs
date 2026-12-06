import {
  boolean,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./common.js";
import { organizations } from "./organizations.js";
import { tenantPolicy } from "./tenant-access.js";

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const trails = pgTable.withRLS(
  "trails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isPublic: boolean("is_public").notNull(),
    geoData: jsonb("geo_data").$type<JsonObject>().notNull(),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("trails_tenant_id_id_key").on(table.tenantId, table.id),
    tenantPolicy("trails", table.tenantId),
  ],
);
