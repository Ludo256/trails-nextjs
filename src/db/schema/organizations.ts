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
import { tenantMembershipPolicy } from "./tenant-access.js";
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
    pgPolicy("organizations_tenant_access", {
      for: "all",
      using: tenantMembershipPolicy(table.id),
      withCheck: tenantMembershipPolicy(table.id),
    }),
    pgPolicy("organizations_bootstrap_insert", {
      for: "insert",
      withCheck: sql`${table.id} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND nullif(current_setting('app.user_id', true), '') IS NOT NULL`,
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
    pgPolicy("organization_memberships_self_access", {
      for: "all",
      using: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND ${table.userId} = nullif(current_setting('app.user_id', true), '')`,
      withCheck: sql`${table.tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND ${table.userId} = nullif(current_setting('app.user_id', true), '')`,
    }),
  ],
);
