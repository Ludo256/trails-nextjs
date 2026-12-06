import { sql } from "drizzle-orm";
import {
  check,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { tenantMembershipPolicy } from "./tenant-access.js";
import { user } from "./auth.js";

export const invitations = pgTable.withRLS(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").$type<"admin" | "staff">().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => user.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (table) => [
    check("invitations_role_check", sql`${table.role} IN ('admin', 'staff')`),
    pgPolicy("invitations_tenant_access", {
      for: "all",
      using: tenantMembershipPolicy(table.tenantId),
      withCheck: tenantMembershipPolicy(table.tenantId),
    }),
    pgPolicy("invitations_token_access", {
      for: "select",
      using: sql`${table.tokenHash} = nullif(current_setting('app.invitation_hash', true), '')`,
    }),
    pgPolicy("invitations_token_update", {
      for: "update",
      using: sql`${table.tokenHash} = nullif(current_setting('app.invitation_hash', true), '')`,
      withCheck: sql`${table.tokenHash} = nullif(current_setting('app.invitation_hash', true), '')`,
    }),
  ],
);
