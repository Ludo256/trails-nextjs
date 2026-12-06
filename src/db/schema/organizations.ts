import { sql } from "drizzle-orm";
import {
  index,
  check,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./common.js";
import { user } from "./auth.js";

export const organizations = pgTable.withRLS(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    targetLanguages: text("target_languages")
      .$type<("en" | "fr")[]>()
      .array()
      .notNull()
      .default(sql`ARRAY['en', 'fr']::text[]`),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "organizations_target_languages_check",
      sql`cardinality(${table.targetLanguages}) > 0
        AND ${table.targetLanguages} <@ ARRAY['en', 'fr']::text[]
        AND array_position(${table.targetLanguages}, NULL) IS NULL`,
    ),
    pgPolicy("organizations_select", {
      for: "select",
      using: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_member(${table.id})`,
    }),
    pgPolicy("organizations_update", {
      for: "update",
      using: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_actor_role(${table.id}) = 'owner'`,
      withCheck: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_actor_role(${table.id}) = 'owner'`,
    }),
  ],
);

export const organizationMemberships = pgTable.withRLS(
  "organization_memberships",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    index("organization_memberships_user_id_idx").on(table.userId),
    pgPolicy("memberships_select", {
      for: "select",
      using: sql`${table.userId} = nullif(current_setting('app.user_id', true), '')
        OR (${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(${table.tenantId}))`,
    }),
    pgPolicy("memberships_insert", {
      for: "insert",
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_actor_role(${table.tenantId}) IN ('owner', 'admin')`,
    }),
    pgPolicy("memberships_delete", {
      for: "delete",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND (organization_actor_role(${table.tenantId}) = 'owner' AND coalesce(organization_user_role(${table.tenantId}, ${table.userId}), 'staff') IN ('admin', 'staff')
          OR organization_actor_role(${table.tenantId}) = 'admin' AND organization_user_role(${table.tenantId}, ${table.userId}) = 'staff')`,
    }),
  ],
);
