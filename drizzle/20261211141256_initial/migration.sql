CREATE TABLE "account" (
	"id" text PRIMARY KEY,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"user_id" text PRIMARY KEY,
	"display_language" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_preferences_display_language_check" CHECK ("display_language" IN ('en', 'fr'))
);
--> statement-breakpoint
CREATE TABLE "organization_memberships" (
	"tenant_id" uuid,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_memberships_pkey" PRIMARY KEY("tenant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "organization_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"target_languages" text[] DEFAULT ARRAY['en', 'fr']::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_target_languages_check" CHECK (cardinality("target_languages") > 0
        AND "target_languages" <@ ARRAY['en', 'fr']::text[]
        AND array_position("target_languages", NULL) IS NULL)
);
--> statement-breakpoint
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "multilingual_texts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"en" text,
	"fr" text,
	CONSTRAINT "multilingual_texts_tenant_id_id_key" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "multilingual_texts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"name" text,
	"name_id" uuid UNIQUE,
	"trails_create" boolean DEFAULT false NOT NULL,
	"trails_update" boolean DEFAULT false NOT NULL,
	"trails_delete" boolean DEFAULT false NOT NULL,
	"trail_condition_updates_create" boolean DEFAULT false NOT NULL,
	"trail_condition_updates_update" boolean DEFAULT false NOT NULL,
	"trail_condition_updates_delete" boolean DEFAULT false NOT NULL,
	"trail_statuses_create" boolean DEFAULT false NOT NULL,
	"trail_statuses_update" boolean DEFAULT false NOT NULL,
	"trail_statuses_delete" boolean DEFAULT false NOT NULL,
	"trail_condition_tags_create" boolean DEFAULT false NOT NULL,
	"trail_condition_tags_update" boolean DEFAULT false NOT NULL,
	"trail_condition_tags_delete" boolean DEFAULT false NOT NULL,
	"displays_create" boolean DEFAULT false NOT NULL,
	"displays_update" boolean DEFAULT false NOT NULL,
	"displays_delete" boolean DEFAULT false NOT NULL,
	"roles_assign" boolean DEFAULT false NOT NULL,
	"roles_manage" boolean DEFAULT false NOT NULL,
	"members_manage" boolean DEFAULT false NOT NULL,
	"trail_reports_create" boolean DEFAULT false NOT NULL,
	"trail_reports_read" boolean DEFAULT false NOT NULL,
	"trail_reports_mark_unreliable" boolean DEFAULT false NOT NULL,
	"public_permissions_manage" boolean DEFAULT false NOT NULL,
	CONSTRAINT "roles_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "roles_owner_or_custom_check" CHECK (("name" IS NOT DISTINCT FROM 'owner' AND "name_id" IS NULL)
        OR ("name" IS NULL AND "name_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" text,
	"tenant_id" uuid,
	"role_id" uuid,
	CONSTRAINT "user_roles_pkey" PRIMARY KEY("tenant_id","user_id","role_id"),
	CONSTRAINT "user_roles_tenant_user_key" UNIQUE("tenant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "user_roles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role_id" uuid,
	"token_hash" text NOT NULL UNIQUE,
	"invited_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"revoked_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"name_id" uuid NOT NULL CONSTRAINT "trails_name_id_key" UNIQUE,
	"parent_id" uuid,
	"difficulty" text NOT NULL,
	"dogs_allowed" boolean NOT NULL,
	"bikes_allowed" boolean NOT NULL,
	"is_public" boolean NOT NULL,
	"geo_data" jsonb,
	"metadata" jsonb DEFAULT '{}' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trails_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "trails_difficulty_check" CHECK ("difficulty" IN ('easy', 'moderate', 'hard', 'very_hard', 'extreme')),
	CONSTRAINT "trails_parent_check" CHECK ("parent_id" IS NULL OR "parent_id" <> "id")
);
--> statement-breakpoint
ALTER TABLE "trails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trail_condition_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"name_id" uuid NOT NULL CONSTRAINT "trail_condition_tags_name_id_key" UNIQUE,
	CONSTRAINT "trail_condition_tags_tenant_id_id_key" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "trail_condition_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trail_statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"name_id" uuid NOT NULL CONSTRAINT "trail_statuses_name_id_key" UNIQUE,
	CONSTRAINT "trail_statuses_tenant_id_id_key" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "trail_statuses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scheduled_action_tags" (
	"tenant_id" uuid,
	"action_id" uuid,
	"condition_tag_id" uuid,
	"operation" text NOT NULL,
	CONSTRAINT "scheduled_action_tags_pkey" PRIMARY KEY("tenant_id","action_id","condition_tag_id"),
	CONSTRAINT "scheduled_action_tags_operation_check" CHECK ("operation" IN ('add', 'remove'))
);
--> statement-breakpoint
ALTER TABLE "scheduled_action_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scheduled_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"sequence" bigint UNIQUE GENERATED ALWAYS AS IDENTITY (sequence name "scheduled_actions_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" uuid NOT NULL,
	"trail_id" uuid NOT NULL,
	"status_id" uuid,
	"reset_condition_tags" boolean DEFAULT false NOT NULL,
	"author_id" text,
	"description" text,
	"effective_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	CONSTRAINT "scheduled_actions_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "scheduled_actions_tenant_id_id_trail_id_key" UNIQUE("tenant_id","id","trail_id")
);
--> statement-breakpoint
ALTER TABLE "scheduled_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trail_condition_update_tags" (
	"tenant_id" uuid,
	"condition_update_id" uuid,
	"condition_tag_id" uuid,
	CONSTRAINT "trail_condition_update_tags_pkey" PRIMARY KEY("tenant_id","condition_update_id","condition_tag_id")
);
--> statement-breakpoint
ALTER TABLE "trail_condition_update_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trail_condition_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"trail_id" uuid NOT NULL,
	"action_id" uuid NOT NULL UNIQUE,
	"status_id" uuid NOT NULL,
	"author_id" text,
	"effective_at" timestamp with time zone NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trail_condition_updates_tenant_id_id_key" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "trail_condition_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trail_report_public_permissions" (
	"id" uuid PRIMARY KEY,
	"create" boolean DEFAULT true NOT NULL,
	"read" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trail_report_public_permissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trail_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"trail_id" uuid NOT NULL,
	"author_id" text,
	"text" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unreliable" boolean DEFAULT false NOT NULL,
	CONSTRAINT "trail_reports_text_check" CHECK (char_length("text") <= 10000 AND "text" ~ '[^[:space:]]')
);
--> statement-breakpoint
ALTER TABLE "trail_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "display_trails" (
	"tenant_id" uuid,
	"display_id" uuid,
	"trail_id" uuid,
	"position" integer NOT NULL,
	CONSTRAINT "display_trails_pkey" PRIMARY KEY("tenant_id","display_id","trail_id"),
	CONSTRAINT "display_trails_position_check" CHECK ("position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "display_trails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "displays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL,
	"public_id" text DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 16) NOT NULL CONSTRAINT "displays_public_id_key" UNIQUE,
	"name_id" uuid NOT NULL CONSTRAINT "displays_name_id_key" UNIQUE,
	"show_status" boolean NOT NULL,
	"show_comments" boolean NOT NULL,
	"show_description" boolean NOT NULL,
	"show_last_updated" boolean NOT NULL,
	"show_difficulty" boolean NOT NULL,
	"show_dogs_allowed" boolean NOT NULL,
	"show_bikes_allowed" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "displays_tenant_id_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "displays_public_id_check" CHECK ("public_id" ~ '^[0-9a-f]{16}$')
);
--> statement-breakpoint
ALTER TABLE "displays" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "authentication_audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "authentication_audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"event" text NOT NULL,
	"outcome" text NOT NULL,
	"actor_id" text,
	"identifier" text,
	"ip_address" text,
	"user_agent" text,
	"country" text,
	"status_code" bigint,
	CONSTRAINT "authentication_audit_events_event_check" CHECK ("event" IN (
      'sign_up', 'sign_in', 'sign_out', 'change_password', 'verify_password',
      'request_password_reset', 'reset_password', 'revoke_session', 'revoke_sessions',
      'revoke_other_sessions'
    )),
	CONSTRAINT "authentication_audit_events_outcome_check" CHECK ("outcome" IN ('success', 'failure', 'error'))
);
--> statement-breakpoint
CREATE TABLE "data_audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "data_audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"actor_id" text,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"operation" text NOT NULL,
	"changes" jsonb NOT NULL,
	CONSTRAINT "data_audit_events_operation_check" CHECK ("operation" IN ('create', 'update', 'delete')),
	CONSTRAINT "data_audit_events_changes_check" CHECK (jsonb_typeof("changes") = 'object')
);
--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");--> statement-breakpoint
CREATE INDEX "organization_memberships_user_id_idx" ON "organization_memberships" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_one_owner_per_tenant" ON "roles" ("tenant_id") WHERE "name" = 'owner';--> statement-breakpoint
CREATE INDEX "user_roles_role_id_idx" ON "user_roles" ("tenant_id","role_id");--> statement-breakpoint
CREATE INDEX "trails_parent_idx" ON "trails" ("tenant_id","parent_id");--> statement-breakpoint
CREATE INDEX "trail_condition_tags_name_id_idx" ON "trail_condition_tags" ("tenant_id","name_id");--> statement-breakpoint
CREATE INDEX "trail_statuses_name_id_idx" ON "trail_statuses" ("tenant_id","name_id");--> statement-breakpoint
CREATE INDEX "scheduled_action_tags_tag_id_idx" ON "scheduled_action_tags" ("tenant_id","condition_tag_id");--> statement-breakpoint
CREATE INDEX "scheduled_actions_due_idx" ON "scheduled_actions" ("tenant_id","applied_at","effective_at");--> statement-breakpoint
CREATE INDEX "scheduled_actions_trail_order_idx" ON "scheduled_actions" ("tenant_id","trail_id","effective_at","sequence");--> statement-breakpoint
CREATE INDEX "scheduled_actions_status_id_idx" ON "scheduled_actions" ("tenant_id","status_id");--> statement-breakpoint
CREATE INDEX "scheduled_actions_author_id_idx" ON "scheduled_actions" ("tenant_id","author_id");--> statement-breakpoint
CREATE INDEX "trail_condition_update_tags_tag_id_idx" ON "trail_condition_update_tags" ("tenant_id","condition_tag_id");--> statement-breakpoint
CREATE INDEX "trail_condition_updates_trail_effective_at_idx" ON "trail_condition_updates" ("tenant_id","trail_id","effective_at");--> statement-breakpoint
CREATE INDEX "trail_condition_updates_status_id_idx" ON "trail_condition_updates" ("tenant_id","status_id");--> statement-breakpoint
CREATE INDEX "trail_condition_updates_author_id_idx" ON "trail_condition_updates" ("tenant_id","author_id");--> statement-breakpoint
CREATE INDEX "trail_reports_trail_observed_idx" ON "trail_reports" ("tenant_id","trail_id","observed_at","id");--> statement-breakpoint
CREATE INDEX "display_trails_trail_id_idx" ON "display_trails" ("tenant_id","trail_id");--> statement-breakpoint
CREATE INDEX "display_trails_order_idx" ON "display_trails" ("tenant_id","display_id","position");--> statement-breakpoint
CREATE INDEX "authentication_audit_events_actor_idx" ON "authentication_audit_events" ("actor_id","occurred_at");--> statement-breakpoint
CREATE INDEX "authentication_audit_events_ip_idx" ON "authentication_audit_events" ("ip_address","occurred_at");--> statement-breakpoint
CREATE INDEX "authentication_audit_events_time_idx" ON "authentication_audit_events" ("occurred_at");--> statement-breakpoint
CREATE INDEX "data_audit_events_entity_idx" ON "data_audit_events" ("entity_type","entity_id","id");--> statement-breakpoint
CREATE INDEX "data_audit_events_actor_idx" ON "data_audit_events" ("actor_id","occurred_at");--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "multilingual_texts" ADD CONSTRAINT "multilingual_texts_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_name_fkey" FOREIGN KEY ("tenant_id","name_id") REFERENCES "multilingual_texts"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_membership_fkey" FOREIGN KEY ("tenant_id","user_id") REFERENCES "organization_memberships"("tenant_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_fkey" FOREIGN KEY ("tenant_id","role_id") REFERENCES "roles"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_role_fkey" FOREIGN KEY ("tenant_id","role_id") REFERENCES "roles"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trails" ADD CONSTRAINT "trails_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trails" ADD CONSTRAINT "trails_name_fkey" FOREIGN KEY ("tenant_id","name_id") REFERENCES "multilingual_texts"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trails" ADD CONSTRAINT "trails_parent_fkey" FOREIGN KEY ("tenant_id","parent_id") REFERENCES "trails"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trail_condition_tags" ADD CONSTRAINT "trail_condition_tags_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_condition_tags" ADD CONSTRAINT "trail_condition_tags_name_fkey" FOREIGN KEY ("tenant_id","name_id") REFERENCES "multilingual_texts"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trail_statuses" ADD CONSTRAINT "trail_statuses_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_statuses" ADD CONSTRAINT "trail_statuses_name_fkey" FOREIGN KEY ("tenant_id","name_id") REFERENCES "multilingual_texts"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "scheduled_action_tags" ADD CONSTRAINT "scheduled_action_tags_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "scheduled_action_tags" ADD CONSTRAINT "scheduled_action_tags_action_fkey" FOREIGN KEY ("tenant_id","action_id") REFERENCES "scheduled_actions"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "scheduled_action_tags" ADD CONSTRAINT "scheduled_action_tags_tag_fkey" FOREIGN KEY ("tenant_id","condition_tag_id") REFERENCES "trail_condition_tags"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "scheduled_actions" ADD CONSTRAINT "scheduled_actions_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "scheduled_actions" ADD CONSTRAINT "scheduled_actions_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "scheduled_actions" ADD CONSTRAINT "scheduled_actions_trail_fkey" FOREIGN KEY ("tenant_id","trail_id") REFERENCES "trails"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "scheduled_actions" ADD CONSTRAINT "scheduled_actions_status_fkey" FOREIGN KEY ("tenant_id","status_id") REFERENCES "trail_statuses"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trail_condition_update_tags" ADD CONSTRAINT "trail_condition_update_tags_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_condition_update_tags" ADD CONSTRAINT "trail_condition_update_tags_update_fkey" FOREIGN KEY ("tenant_id","condition_update_id") REFERENCES "trail_condition_updates"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_condition_update_tags" ADD CONSTRAINT "trail_condition_update_tags_tag_fkey" FOREIGN KEY ("tenant_id","condition_tag_id") REFERENCES "trail_condition_tags"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trail_condition_updates" ADD CONSTRAINT "trail_condition_updates_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_condition_updates" ADD CONSTRAINT "trail_condition_updates_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "trail_condition_updates" ADD CONSTRAINT "trail_condition_updates_trail_fkey" FOREIGN KEY ("tenant_id","trail_id") REFERENCES "trails"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_condition_updates" ADD CONSTRAINT "trail_condition_updates_action_fkey" FOREIGN KEY ("tenant_id","action_id","trail_id") REFERENCES "scheduled_actions"("tenant_id","id","trail_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_condition_updates" ADD CONSTRAINT "trail_condition_updates_status_fkey" FOREIGN KEY ("tenant_id","status_id") REFERENCES "trail_statuses"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "trail_report_public_permissions" ADD CONSTRAINT "trail_report_public_permissions_id_organizations_id_fkey" FOREIGN KEY ("id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_reports" ADD CONSTRAINT "trail_reports_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "trail_reports" ADD CONSTRAINT "trail_reports_trail_fkey" FOREIGN KEY ("tenant_id","trail_id") REFERENCES "trails"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "display_trails" ADD CONSTRAINT "display_trails_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "display_trails" ADD CONSTRAINT "display_trails_display_fkey" FOREIGN KEY ("tenant_id","display_id") REFERENCES "displays"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "display_trails" ADD CONSTRAINT "display_trails_trail_fkey" FOREIGN KEY ("tenant_id","trail_id") REFERENCES "trails"("tenant_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "displays" ADD CONSTRAINT "displays_tenant_id_organizations_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "displays" ADD CONSTRAINT "displays_name_fkey" FOREIGN KEY ("tenant_id","name_id") REFERENCES "multilingual_texts"("tenant_id","id") ON DELETE RESTRICT;--> statement-breakpoint
CREATE POLICY "memberships_select" ON "organization_memberships" AS PERMISSIVE FOR SELECT TO public USING ("organization_memberships"."user_id" = nullif(current_setting('app.user_id', true), '')
        OR ("organization_memberships"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member("organization_memberships"."tenant_id")));--> statement-breakpoint
CREATE POLICY "memberships_insert" ON "organization_memberships" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("organization_memberships"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_actor_role("organization_memberships"."tenant_id") = 'owner');--> statement-breakpoint
CREATE POLICY "memberships_delete" ON "organization_memberships" AS PERMISSIVE FOR DELETE TO public USING ("organization_memberships"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("organization_memberships"."tenant_id", 'members_manage')
        AND (organization_user_role("organization_memberships"."tenant_id", "organization_memberships"."user_id") IS DISTINCT FROM 'owner'
          OR organization_actor_role("organization_memberships"."tenant_id") = 'owner'));--> statement-breakpoint
CREATE POLICY "organizations_select" ON "organizations" AS PERMISSIVE FOR SELECT TO public USING ("organizations"."id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_member("organizations"."id"));--> statement-breakpoint
CREATE POLICY "organizations_update" ON "organizations" AS PERMISSIVE FOR UPDATE TO public USING ("organizations"."id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_actor_role("organizations"."id") = 'owner') WITH CHECK ("organizations"."id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_actor_role("organizations"."id") = 'owner');--> statement-breakpoint
CREATE POLICY "multilingual_texts_select" ON "multilingual_texts" AS PERMISSIVE FOR SELECT TO public USING ("multilingual_texts"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "multilingual_texts"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "multilingual_texts_insert" ON "multilingual_texts" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("multilingual_texts"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "multilingual_texts"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    )
      AND (organization_actor_role("multilingual_texts"."tenant_id") = 'owner' OR organization_can("multilingual_texts"."tenant_id", 'trails_create')
        OR organization_can("multilingual_texts"."tenant_id", 'trail_statuses_create') OR organization_can("multilingual_texts"."tenant_id", 'trail_condition_tags_create')
        OR organization_can("multilingual_texts"."tenant_id", 'displays_create') OR organization_can("multilingual_texts"."tenant_id", 'roles_manage')));--> statement-breakpoint
CREATE POLICY "multilingual_texts_update" ON "multilingual_texts" AS PERMISSIVE FOR UPDATE TO public USING ("multilingual_texts"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "multilingual_texts"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND
      (organization_actor_role("multilingual_texts"."tenant_id") = 'owner'
        OR (organization_can("multilingual_texts"."tenant_id", 'trails_update') AND EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = "multilingual_texts"."tenant_id" AND t.name_id = "multilingual_texts"."id"))
        OR (organization_can("multilingual_texts"."tenant_id", 'trail_statuses_update') AND EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = "multilingual_texts"."tenant_id" AND s.name_id = "multilingual_texts"."id"))
        OR (organization_can("multilingual_texts"."tenant_id", 'trail_condition_tags_update') AND EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = "multilingual_texts"."tenant_id" AND c.name_id = "multilingual_texts"."id"))
        OR (organization_can("multilingual_texts"."tenant_id", 'displays_update') AND EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = "multilingual_texts"."tenant_id" AND d.name_id = "multilingual_texts"."id"))
        OR (organization_can("multilingual_texts"."tenant_id", 'roles_manage') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = "multilingual_texts"."tenant_id" AND r.name_id = "multilingual_texts"."id" AND r.name IS NULL)))) WITH CHECK ("multilingual_texts"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "multilingual_texts"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "multilingual_texts_delete" ON "multilingual_texts" AS PERMISSIVE FOR DELETE TO public USING ("multilingual_texts"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "multilingual_texts"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND
      (organization_actor_role("multilingual_texts"."tenant_id") = 'owner' OR organization_can("multilingual_texts"."tenant_id", 'trail_statuses_delete') OR organization_can("multilingual_texts"."tenant_id", 'trail_condition_tags_delete') OR organization_can("multilingual_texts"."tenant_id", 'displays_delete') OR organization_can("multilingual_texts"."tenant_id", 'roles_manage')));--> statement-breakpoint
CREATE POLICY "roles_select" ON "roles" AS PERMISSIVE FOR SELECT TO public USING ("roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member("roles"."tenant_id"));--> statement-breakpoint
CREATE POLICY "roles_insert" ON "roles" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("roles"."tenant_id", 'roles_manage') AND "roles"."name" IS NULL AND organization_can_grant_permissions("roles"."tenant_id", to_jsonb(roles)));--> statement-breakpoint
CREATE POLICY "roles_update" ON "roles" AS PERMISSIVE FOR UPDATE TO public USING ("roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("roles"."tenant_id", 'roles_manage') AND "roles"."name" IS NULL) WITH CHECK ("roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("roles"."tenant_id", 'roles_manage') AND "roles"."name" IS NULL AND organization_can_grant_permissions("roles"."tenant_id", to_jsonb(roles))
            AND organization_role_edit_allowed("roles"."tenant_id", "roles"."id", to_jsonb(roles)));--> statement-breakpoint
CREATE POLICY "roles_delete" ON "roles" AS PERMISSIVE FOR DELETE TO public USING ("roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("roles"."tenant_id", 'roles_manage') AND "roles"."name" IS NULL);--> statement-breakpoint
CREATE POLICY "user_roles_select" ON "user_roles" AS PERMISSIVE FOR SELECT TO public USING ("user_roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member("user_roles"."tenant_id"));--> statement-breakpoint
CREATE POLICY "user_roles_insert" ON "user_roles" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("user_roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("user_roles"."tenant_id", 'roles_assign')
        AND "user_roles"."user_id" <> nullif(current_setting('app.user_id', true), '')
        AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = "user_roles"."tenant_id" AND r.id = "user_roles"."role_id"
          AND (r.name IS NULL OR organization_actor_role("user_roles"."tenant_id") = 'owner')
          AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r))));--> statement-breakpoint
CREATE POLICY "user_roles_delete" ON "user_roles" AS PERMISSIVE FOR DELETE TO public USING ("user_roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("user_roles"."tenant_id", 'roles_assign')
        AND (organization_user_role("user_roles"."tenant_id", "user_roles"."user_id") IS DISTINCT FROM 'owner'
          OR organization_actor_role("user_roles"."tenant_id") = 'owner'));--> statement-breakpoint
CREATE POLICY "user_roles_update" ON "user_roles" AS PERMISSIVE FOR UPDATE TO public USING ("user_roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("user_roles"."tenant_id", 'roles_assign')
        AND (organization_user_role("user_roles"."tenant_id", "user_roles"."user_id") IS DISTINCT FROM 'owner'
          OR organization_actor_role("user_roles"."tenant_id") = 'owner')) WITH CHECK ("user_roles"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("user_roles"."tenant_id", 'roles_assign')
        AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = "user_roles"."tenant_id" AND r.id = "user_roles"."role_id"
          AND (r.name IS NULL OR (organization_actor_role("user_roles"."tenant_id") = 'owner'
            AND ("user_roles"."user_id" <> nullif(current_setting('app.user_id', true), '')
              OR organization_user_role("user_roles"."tenant_id", "user_roles"."user_id") = 'owner')))
          AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r))));--> statement-breakpoint
CREATE POLICY "invitations_insert" ON "invitations" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("invitations"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND "invitations"."invited_by" = nullif(current_setting('app.user_id', true), '')
        AND organization_can("invitations"."tenant_id", 'members_manage')
        AND ("invitations"."role_id" IS NULL OR (organization_can("invitations"."tenant_id", 'roles_assign') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = "invitations"."tenant_id" AND r.id = "invitations"."role_id" AND r.name IS NULL AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r))))));--> statement-breakpoint
CREATE POLICY "invitations_select" ON "invitations" AS PERMISSIVE FOR SELECT TO public USING ("invitations"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND (organization_can("invitations"."tenant_id", 'members_manage') OR organization_can("invitations"."tenant_id", 'roles_manage')));--> statement-breakpoint
CREATE POLICY "invitations_delete" ON "invitations" AS PERMISSIVE FOR DELETE TO public USING ("invitations"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("invitations"."tenant_id", 'roles_manage') AND ("invitations"."accepted_at" IS NOT NULL OR "invitations"."expires_at" <= now()));--> statement-breakpoint
CREATE POLICY "trails_select" ON "trails" AS PERMISSIVE FOR SELECT TO public USING ("trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "trails_insert" ON "trails" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trails"."tenant_id", 'trails_create'));--> statement-breakpoint
CREATE POLICY "trails_update" ON "trails" AS PERMISSIVE FOR UPDATE TO public USING ("trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND "trails"."archived_at" IS NULL
        AND (organization_can("trails"."tenant_id", 'trails_update') OR organization_can("trails"."tenant_id", 'trails_delete'))) WITH CHECK ("trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND
        (("trails"."archived_at" IS NULL AND organization_can("trails"."tenant_id", 'trails_update'))
          OR ("trails"."archived_at" IS NOT NULL AND organization_can("trails"."tenant_id", 'trails_delete'))));--> statement-breakpoint
CREATE POLICY "trail_condition_tags_select" ON "trail_condition_tags" AS PERMISSIVE FOR SELECT TO public USING ("trail_condition_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "trail_condition_tags_insert" ON "trail_condition_tags" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("trail_condition_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_tags"."tenant_id", 'trail_condition_tags_create'));--> statement-breakpoint
CREATE POLICY "trail_condition_tags_update" ON "trail_condition_tags" AS PERMISSIVE FOR UPDATE TO public USING ("trail_condition_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_tags"."tenant_id", 'trail_condition_tags_update')) WITH CHECK ("trail_condition_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_tags"."tenant_id", 'trail_condition_tags_update'));--> statement-breakpoint
CREATE POLICY "trail_condition_tags_delete" ON "trail_condition_tags" AS PERMISSIVE FOR DELETE TO public USING ("trail_condition_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_tags"."tenant_id", 'trail_condition_tags_delete'));--> statement-breakpoint
CREATE POLICY "trail_statuses_select" ON "trail_statuses" AS PERMISSIVE FOR SELECT TO public USING ("trail_statuses"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_statuses"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "trail_statuses_insert" ON "trail_statuses" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("trail_statuses"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_statuses"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_statuses"."tenant_id", 'trail_statuses_create'));--> statement-breakpoint
CREATE POLICY "trail_statuses_update" ON "trail_statuses" AS PERMISSIVE FOR UPDATE TO public USING ("trail_statuses"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_statuses"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_statuses"."tenant_id", 'trail_statuses_update')) WITH CHECK ("trail_statuses"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_statuses"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_statuses"."tenant_id", 'trail_statuses_update'));--> statement-breakpoint
CREATE POLICY "trail_statuses_delete" ON "trail_statuses" AS PERMISSIVE FOR DELETE TO public USING ("trail_statuses"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_statuses"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_statuses"."tenant_id", 'trail_statuses_delete'));--> statement-breakpoint
CREATE POLICY "scheduled_action_tags_select" ON "scheduled_action_tags" AS PERMISSIVE FOR SELECT TO public USING ("scheduled_action_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_action_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "scheduled_action_tags_insert" ON "scheduled_action_tags" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("scheduled_action_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_action_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND (
        (organization_can("scheduled_action_tags"."tenant_id", 'trail_condition_updates_create') AND
          EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "scheduled_action_tags"."tenant_id"
            AND a.id = "scheduled_action_tags"."action_id"
            AND a.author_id = nullif(current_setting('app.user_id', true), '')
            AND a.created_at = transaction_timestamp()))
        OR (organization_can("scheduled_action_tags"."tenant_id", 'trail_condition_updates_update') AND
          EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "scheduled_action_tags"."tenant_id"
            AND a.id = "scheduled_action_tags"."action_id" AND a.applied_at IS NULL AND a.effective_at > now()
            )
        )
      ));--> statement-breakpoint
CREATE POLICY "scheduled_action_tags_delete" ON "scheduled_action_tags" AS PERMISSIVE FOR DELETE TO public USING ("scheduled_action_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_action_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("scheduled_action_tags"."tenant_id", 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "scheduled_action_tags"."tenant_id"
          AND a.id = "scheduled_action_tags"."action_id" AND a.applied_at IS NULL AND a.effective_at > now()));--> statement-breakpoint
CREATE POLICY "scheduled_actions_select" ON "scheduled_actions" AS PERMISSIVE FOR SELECT TO public USING ("scheduled_actions"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_actions"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "scheduled_actions_insert" ON "scheduled_actions" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("scheduled_actions"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_actions"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("scheduled_actions"."tenant_id", 'trail_condition_updates_create')
        AND "scheduled_actions"."author_id" = nullif(current_setting('app.user_id', true), '')
        AND "scheduled_actions"."applied_at" IS NOT NULL AND "scheduled_actions"."effective_at" <= "scheduled_actions"."applied_at"
        AND "scheduled_actions"."applied_at" <= clock_timestamp() AND "scheduled_actions"."status_id" IS NOT NULL);--> statement-breakpoint
CREATE POLICY "scheduled_actions_update" ON "scheduled_actions" AS PERMISSIVE FOR UPDATE TO public USING ("scheduled_actions"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_actions"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("scheduled_actions"."tenant_id", 'trail_condition_updates_update')
        AND "scheduled_actions"."applied_at" IS NULL AND "scheduled_actions"."effective_at" > now()) WITH CHECK ("scheduled_actions"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_actions"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("scheduled_actions"."tenant_id", 'trail_condition_updates_update')
        AND "scheduled_actions"."applied_at" IS NULL AND "scheduled_actions"."effective_at" > now());--> statement-breakpoint
CREATE POLICY "scheduled_actions_delete" ON "scheduled_actions" AS PERMISSIVE FOR DELETE TO public USING ("scheduled_actions"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "scheduled_actions"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("scheduled_actions"."tenant_id", 'trail_condition_updates_delete')
        AND "scheduled_actions"."applied_at" IS NULL AND "scheduled_actions"."effective_at" > now());--> statement-breakpoint
CREATE POLICY "trail_condition_update_tags_select" ON "trail_condition_update_tags" AS PERMISSIVE FOR SELECT TO public USING ("trail_condition_update_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_update_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "trail_condition_update_tags_insert" ON "trail_condition_update_tags" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("trail_condition_update_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_update_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND (
        (organization_can("trail_condition_update_tags"."tenant_id", 'trail_condition_updates_create') AND
          EXISTS (SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
            ON a.tenant_id = r.tenant_id AND a.id = r.action_id
            WHERE r.tenant_id = "trail_condition_update_tags"."tenant_id" AND r.id = "trail_condition_update_tags"."condition_update_id"
            AND r.author_id = nullif(current_setting('app.user_id', true), '')
            AND r.created_at = transaction_timestamp() AND a.created_at = transaction_timestamp()))
        OR (organization_can("trail_condition_update_tags"."tenant_id", 'trail_condition_updates_update') AND
          EXISTS (SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
            ON a.tenant_id = r.tenant_id AND a.id = r.action_id
            WHERE r.tenant_id = "trail_condition_update_tags"."tenant_id" AND r.id = "trail_condition_update_tags"."condition_update_id"
            AND a.applied_at IS NULL AND a.effective_at > now()))
      ));--> statement-breakpoint
CREATE POLICY "trail_condition_update_tags_delete" ON "trail_condition_update_tags" AS PERMISSIVE FOR DELETE TO public USING ("trail_condition_update_tags"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_update_tags"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_update_tags"."tenant_id", 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
          WHERE r.tenant_id = "trail_condition_update_tags"."tenant_id" AND r.id = "trail_condition_update_tags"."condition_update_id"
          AND a.applied_at IS NULL AND a.effective_at > now()));--> statement-breakpoint
CREATE POLICY "trail_condition_updates_select" ON "trail_condition_updates" AS PERMISSIVE FOR SELECT TO public USING ("trail_condition_updates"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_updates"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "trail_condition_updates_insert" ON "trail_condition_updates" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("trail_condition_updates"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_updates"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_updates"."tenant_id", 'trail_condition_updates_create')
        AND "trail_condition_updates"."author_id" = nullif(current_setting('app.user_id', true), '')
        AND "trail_condition_updates"."effective_at" <= clock_timestamp()
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "trail_condition_updates"."tenant_id"
          AND a.id = "trail_condition_updates"."action_id" AND a.applied_at IS NOT NULL
          AND a.effective_at = "trail_condition_updates"."effective_at"));--> statement-breakpoint
CREATE POLICY "trail_condition_updates_update" ON "trail_condition_updates" AS PERMISSIVE FOR UPDATE TO public USING ("trail_condition_updates"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_updates"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_updates"."tenant_id", 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "trail_condition_updates"."tenant_id"
          AND a.id = "trail_condition_updates"."action_id" AND a.applied_at IS NULL AND a.effective_at > now())) WITH CHECK ("trail_condition_updates"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_updates"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_updates"."tenant_id", 'trail_condition_updates_update')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "trail_condition_updates"."tenant_id"
          AND a.id = "trail_condition_updates"."action_id" AND a.applied_at IS NULL AND a.effective_at > now()));--> statement-breakpoint
CREATE POLICY "trail_condition_updates_delete" ON "trail_condition_updates" AS PERMISSIVE FOR DELETE TO public USING ("trail_condition_updates"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "trail_condition_updates"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("trail_condition_updates"."tenant_id", 'trail_condition_updates_delete')
        AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = "trail_condition_updates"."tenant_id"
          AND a.id = "trail_condition_updates"."action_id" AND a.applied_at IS NULL AND a.effective_at > now()));--> statement-breakpoint
CREATE POLICY "trail_report_public_permissions_select" ON "trail_report_public_permissions" AS PERMISSIVE FOR SELECT TO public USING ("trail_report_public_permissions"."id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can("trail_report_public_permissions"."id", 'public_permissions_manage'));--> statement-breakpoint
CREATE POLICY "trail_report_public_permissions_update" ON "trail_report_public_permissions" AS PERMISSIVE FOR UPDATE TO public USING ("trail_report_public_permissions"."id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can("trail_report_public_permissions"."id", 'public_permissions_manage')) WITH CHECK ("trail_report_public_permissions"."id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND organization_can("trail_report_public_permissions"."id", 'public_permissions_manage'));--> statement-breakpoint
CREATE POLICY "trail_reports_select" ON "trail_reports" AS PERMISSIVE FOR SELECT TO public USING ("trail_reports"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND trail_report_can("trail_reports"."tenant_id", 'read'));--> statement-breakpoint
CREATE POLICY "trail_reports_insert" ON "trail_reports" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("trail_reports"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
        AND trail_report_can("trail_reports"."tenant_id", 'create')
        AND "trail_reports"."author_id" IS NOT DISTINCT FROM nullif(current_setting('app.user_id', true), '')
        AND "trail_reports"."observed_at" <= clock_timestamp() AND NOT "trail_reports"."unreliable");--> statement-breakpoint
CREATE POLICY "trail_reports_update" ON "trail_reports" AS PERMISSIVE FOR UPDATE TO public USING ("trail_reports"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can("trail_reports"."tenant_id", 'trail_reports_mark_unreliable')) WITH CHECK ("trail_reports"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can("trail_reports"."tenant_id", 'trail_reports_mark_unreliable'));--> statement-breakpoint
CREATE POLICY "display_trails_select" ON "display_trails" AS PERMISSIVE FOR SELECT TO public USING ("display_trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "display_trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "display_trails_insert" ON "display_trails" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("display_trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "display_trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    )
        AND (organization_can("display_trails"."tenant_id", 'displays_create') OR organization_can("display_trails"."tenant_id", 'displays_update')));--> statement-breakpoint
CREATE POLICY "display_trails_update" ON "display_trails" AS PERMISSIVE FOR UPDATE TO public USING ("display_trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "display_trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("display_trails"."tenant_id", 'displays_update')) WITH CHECK ("display_trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "display_trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("display_trails"."tenant_id", 'displays_update'));--> statement-breakpoint
CREATE POLICY "display_trails_delete" ON "display_trails" AS PERMISSIVE FOR DELETE TO public USING ("display_trails"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "display_trails"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("display_trails"."tenant_id", 'displays_update'));--> statement-breakpoint
CREATE POLICY "displays_select" ON "displays" AS PERMISSIVE FOR SELECT TO public USING ("displays"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "displays"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ));--> statement-breakpoint
CREATE POLICY "displays_insert" ON "displays" AS PERMISSIVE FOR INSERT TO public WITH CHECK ("displays"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "displays"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("displays"."tenant_id", 'displays_create'));--> statement-breakpoint
CREATE POLICY "displays_update" ON "displays" AS PERMISSIVE FOR UPDATE TO public USING ("displays"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "displays"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("displays"."tenant_id", 'displays_update')) WITH CHECK ("displays"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "displays"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("displays"."tenant_id", 'displays_update'));--> statement-breakpoint
CREATE POLICY "displays_delete" ON "displays" AS PERMISSIVE FOR DELETE TO public USING ("displays"."tenant_id" = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM organization_memberships
      WHERE organization_memberships.tenant_id = "displays"."tenant_id"
        AND organization_memberships.user_id = nullif(current_setting('app.user_id', true), '')
    ) AND organization_can("displays"."tenant_id", 'displays_delete'));