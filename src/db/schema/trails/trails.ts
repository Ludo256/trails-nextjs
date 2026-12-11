import { sql } from "drizzle-orm";
import {
  boolean, check, foreignKey, index, jsonb, pgPolicy, pgTable, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "../common.js";
import { multilingualTexts } from "../multilingual-text.js";
import { organizations } from "../organizations.js";
import { tenantMembershipPolicy } from "../tenant-access.js";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type TrailDifficulty = "easy" | "moderate" | "hard" | "very_hard" | "extreme";

export const trails = pgTable.withRLS(
  "trails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    nameId: uuid("name_id").notNull(),
    parentId: uuid("parent_id"),
    difficulty: text("difficulty").$type<TrailDifficulty>().notNull(),
    dogsAllowed: boolean("dogs_allowed").notNull(),
    bikesAllowed: boolean("bikes_allowed").notNull(),
    isPublic: boolean("is_public").notNull(),
    geoData: jsonb("geo_data").$type<JsonObject>(),
    metadata: jsonb("metadata").$type<JsonObject>().notNull().default({}),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("trails_tenant_id_id_key").on(table.tenantId, table.id),
    unique("trails_name_id_key").on(table.nameId),
    foreignKey({ columns: [table.tenantId, table.nameId], foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id], name: "trails_name_fkey" }).onDelete("restrict"),
    foreignKey({ columns: [table.tenantId, table.parentId], foreignColumns: [table.tenantId, table.id], name: "trails_parent_fkey" }).onDelete("restrict"),
    check("trails_difficulty_check", sql`${table.difficulty} IN ('easy', 'moderate', 'hard', 'very_hard', 'extreme')`),
    check("trails_parent_check", sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`),
    index("trails_parent_idx").on(table.tenantId, table.parentId),
    pgPolicy("trails_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trails_read')`,
    }),
    pgPolicy("trails_insert", { for: "insert", withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trails_create')` }),
    pgPolicy("trails_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND ${table.archivedAt} IS NULL
        AND (organization_can(${table.tenantId}, 'trails_update') OR organization_can(${table.tenantId}, 'trails_delete'))`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND
        ((${table.archivedAt} IS NULL AND organization_can(${table.tenantId}, 'trails_update'))
          OR (${table.archivedAt} IS NOT NULL AND organization_can(${table.tenantId}, 'trails_delete')))`,
    }),
  ],
);
