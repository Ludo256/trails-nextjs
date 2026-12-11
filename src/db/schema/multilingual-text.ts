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
    pgPolicy("multilingual_texts_select", { for: "select", using: sql`${tenantMembershipPolicy(table.tenantId)} AND (
      EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = ${table.tenantId} AND t.name_id = ${table.id}
        AND organization_can(t.tenant_id, 'trails_read'))
      OR EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = ${table.tenantId} AND s.name_id = ${table.id}
        AND organization_can(s.tenant_id, 'trail_statuses_read'))
      OR EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = ${table.tenantId} AND c.name_id = ${table.id}
        AND organization_can(c.tenant_id, 'trail_condition_tags_read'))
      OR EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = ${table.tenantId} AND d.name_id = ${table.id}
        AND organization_can(d.tenant_id, 'displays_read'))
      OR EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = ${table.tenantId} AND r.name_id = ${table.id})
    )` }),
    pgPolicy("multilingual_texts_insert", { for: "insert", withCheck: sql`${tenantMembershipPolicy(table.tenantId)}
      AND (organization_actor_role(${table.tenantId}) = 'owner' OR organization_can(${table.tenantId}, 'trails_create')
        OR organization_can(${table.tenantId}, 'trail_statuses_create') OR organization_can(${table.tenantId}, 'trail_condition_tags_create')
        OR organization_can(${table.tenantId}, 'displays_create') OR organization_can(${table.tenantId}, 'roles_manage'))` }),
    pgPolicy("multilingual_texts_update", { for: "update", using: sql`${tenantMembershipPolicy(table.tenantId)} AND
      (organization_actor_role(${table.tenantId}) = 'owner'
        OR (organization_can(${table.tenantId}, 'trails_update') AND EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = ${table.tenantId} AND t.name_id = ${table.id}))
        OR (organization_can(${table.tenantId}, 'trail_statuses_update') AND EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = ${table.tenantId} AND s.name_id = ${table.id}))
        OR (organization_can(${table.tenantId}, 'trail_condition_tags_update') AND EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = ${table.tenantId} AND c.name_id = ${table.id}))
        OR (organization_can(${table.tenantId}, 'displays_update') AND EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = ${table.tenantId} AND d.name_id = ${table.id}))
        OR (organization_can(${table.tenantId}, 'roles_manage') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = ${table.tenantId} AND r.name_id = ${table.id} AND r.name IS NULL)))`,
      withCheck: tenantMembershipPolicy(table.tenantId) }),
    pgPolicy("multilingual_texts_delete", { for: "delete", using: sql`${tenantMembershipPolicy(table.tenantId)} AND
      (organization_actor_role(${table.tenantId}) = 'owner' OR organization_can(${table.tenantId}, 'trail_statuses_delete') OR organization_can(${table.tenantId}, 'trail_condition_tags_delete') OR organization_can(${table.tenantId}, 'displays_delete') OR organization_can(${table.tenantId}, 'roles_manage'))` }),
  ],
);
