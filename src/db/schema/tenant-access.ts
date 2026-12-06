import { sql } from "drizzle-orm";
import { pgPolicy } from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export function tenantMembershipPolicy(tenantId: AnyPgColumn) {
  return sql`${tenantId} = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = ${tenantId}
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    )`;
}

export function tenantPolicy(name: string, tenantId: AnyPgColumn) {
  const access = tenantMembershipPolicy(tenantId);
  return pgPolicy(`${name}_tenant_isolation`, {
    for: "all",
    using: access,
    withCheck: access,
  });
}
