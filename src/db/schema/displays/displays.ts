import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "../common.js";
import { organizations } from "../organizations.js";
import { tenantMembershipPolicy } from "../tenant-access.js";
import { multilingualTexts } from "../multilingual-text.js";
import { trails } from "../trails/trails.js";

export const displays = pgTable.withRLS(
  "displays",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    publicId: text("public_id").notNull().default(sql`substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)`),
    nameId: uuid("name_id").notNull(),
    isPublic: boolean("is_public").notNull().default(true),
    showStatus: boolean("show_status").notNull(),
    showComments: boolean("show_comments").notNull(),
    showDescription: boolean("show_description").notNull(),
    showLastUpdated: boolean("show_last_updated").notNull(),
    showDifficulty: boolean("show_difficulty").notNull(),
    showDogsAllowed: boolean("show_dogs_allowed").notNull(),
    showBikesAllowed: boolean("show_bikes_allowed").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique("displays_tenant_id_id_key").on(table.tenantId, table.id),
    unique("displays_name_id_key").on(table.nameId),
    foreignKey({ columns: [table.tenantId, table.nameId], foreignColumns: [multilingualTexts.tenantId, multilingualTexts.id], name: "displays_name_fkey" }).onDelete("restrict"),
    unique("displays_public_id_key").on(table.publicId),
    check("displays_public_id_check", sql`${table.publicId} ~ '^[0-9a-f]{16}$'`),
    pgPolicy("displays_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'displays_read')`,
    }),
    pgPolicy("displays_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'displays_create')`,
    }),
    pgPolicy("displays_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'displays_update')`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'displays_update')`,
    }),
    pgPolicy("displays_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'displays_delete')`,
    }),
  ],
);

export const displayTrails = pgTable.withRLS(
  "display_trails",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    displayId: uuid("display_id").notNull(),
    trailId: uuid("trail_id").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.displayId, table.trailId] }),
    foreignKey({
      columns: [table.tenantId, table.displayId],
      foreignColumns: [displays.tenantId, displays.id],
      name: "display_trails_display_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.trailId],
      foreignColumns: [trails.tenantId, trails.id],
      name: "display_trails_trail_fkey",
    }).onDelete("cascade"),
    check("display_trails_position_check", sql`${table.position} >= 0`),
    index("display_trails_trail_id_idx").on(table.tenantId, table.trailId),
    index("display_trails_order_idx").on(table.tenantId, table.displayId, table.position),
    pgPolicy("display_trails_select", {
      for: "select",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'displays_read')`,
    }),
    pgPolicy("display_trails_insert", {
      for: "insert",
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)}
        AND organization_can(${table.tenantId}, 'trails_read')
        AND (organization_can(${table.tenantId}, 'displays_create') OR organization_can(${table.tenantId}, 'displays_update'))`,
    }),
    pgPolicy("display_trails_update", {
      for: "update",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trails_read') AND organization_can(${table.tenantId}, 'displays_update')`,
      withCheck: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trails_read') AND organization_can(${table.tenantId}, 'displays_update')`,
    }),
    pgPolicy("display_trails_delete", {
      for: "delete",
      using: sql`${tenantMembershipPolicy(table.tenantId)} AND organization_can(${table.tenantId}, 'trails_read') AND organization_can(${table.tenantId}, 'displays_update')`,
    }),
  ],
);
