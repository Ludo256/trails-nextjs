-- Development schema baseline. Keep in sync with src/db/schema and database behavior.

-- Baseline segment: 20261205193000_auth
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token"),
	CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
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
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");

--> statement-breakpoint

-- Baseline segment: 20261205210000_audit
CREATE TABLE "data_audit_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "occurred_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  "actor_id" text,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "operation" text NOT NULL CHECK ("operation" IN ('create', 'update', 'delete')),
  "changes" jsonb NOT NULL CHECK (jsonb_typeof("changes") = 'object')
);
--> statement-breakpoint
CREATE INDEX "data_audit_events_entity_idx" ON "data_audit_events" ("entity_type", "entity_id", "id");
--> statement-breakpoint
CREATE INDEX "data_audit_events_actor_idx" ON "data_audit_events" ("actor_id", "occurred_at");
--> statement-breakpoint
CREATE TABLE "authentication_audit_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "occurred_at" timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  "event" text NOT NULL CHECK ("event" IN (
    'sign_up', 'sign_in', 'sign_out', 'change_password', 'verify_password',
    'request_password_reset', 'reset_password', 'revoke_session', 'revoke_sessions',
    'revoke_other_sessions'
  )),
  "outcome" text NOT NULL CHECK ("outcome" IN ('success', 'failure', 'error')),
  "actor_id" text,
  "identifier" text,
  "ip_address" text,
  "user_agent" text,
  "country" text,
  "status_code" bigint
);
--> statement-breakpoint
CREATE INDEX "authentication_audit_events_actor_idx" ON "authentication_audit_events" ("actor_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX "authentication_audit_events_ip_idx" ON "authentication_audit_events" ("ip_address", "occurred_at");
--> statement-breakpoint
CREATE INDEX "authentication_audit_events_time_idx" ON "authentication_audit_events" ("occurred_at");
--> statement-breakpoint
CREATE FUNCTION audit_user_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
  actor text := nullif(current_setting('app.user_id', true), '');
  subject_id text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_data := jsonb_build_object('id', OLD.id, 'name', OLD.name, 'email', OLD.email,
      'email_verified', OLD.email_verified, 'image', OLD.image,
      'created_at', OLD.created_at, 'updated_at', OLD.updated_at);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_data := jsonb_build_object('id', NEW.id, 'name', NEW.name, 'email', NEW.email,
      'email_verified', NEW.email_verified, 'image', NEW.image,
      'created_at', NEW.created_at, 'updated_at', NEW.updated_at);
  END IF;

  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff
  FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;

  IF diff <> '{}'::jsonb THEN
    subject_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
    IF actor IS NULL AND TG_OP = 'INSERT'
      AND current_setting('app.audit_self_registration', true) = 'true' THEN
      actor := subject_id;
    END IF;
    INSERT INTO data_audit_events (actor_id, entity_type, entity_id, operation, changes)
    VALUES (actor, 'user', subject_id,
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "user_audit_changes" AFTER INSERT OR UPDATE OR DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION audit_user_change();
--> statement-breakpoint
CREATE FUNCTION prevent_audit_modification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit events are append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "data_audit_events_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE
ON "data_audit_events" FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_modification();
--> statement-breakpoint
CREATE TRIGGER "authentication_audit_events_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE
ON "authentication_audit_events" FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_modification();

--> statement-breakpoint

-- Baseline segment: 20261205220000_user_preferences
CREATE TABLE "user_preferences" (
  "user_id" text PRIMARY KEY NOT NULL,
  "display_language" text DEFAULT 'en' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_preferences_user_id_user_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE cascade,
  CONSTRAINT "user_preferences_display_language_check"
    CHECK ("display_language" IN ('en', 'fr'))
);
--> statement-breakpoint
CREATE FUNCTION audit_user_preferences_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
  actor text := nullif(current_setting('app.user_id', true), '');
  subject_id text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_data := jsonb_build_object('display_language', OLD.display_language);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_data := jsonb_build_object('display_language', NEW.display_language);
  END IF;

  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff
  FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;

  IF diff <> '{}'::jsonb THEN
    subject_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    INSERT INTO data_audit_events (actor_id, entity_type, entity_id, operation, changes)
    VALUES (actor, 'user_preferences', subject_id,
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "user_preferences_audit_changes"
AFTER INSERT OR UPDATE OR DELETE ON "user_preferences"
FOR EACH ROW EXECUTE FUNCTION audit_user_preferences_change();

--> statement-breakpoint

-- Baseline segment: 20261205230000_organizations
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  target_languages text[] NOT NULL DEFAULT ARRAY['en', 'fr']::text[],
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT organizations_target_languages_check CHECK (
    cardinality(target_languages) > 0
    AND target_languages <@ ARRAY['en', 'fr']::text[]
    AND array_position(target_languages, NULL) IS NULL
  )
);
--> statement-breakpoint
CREATE TABLE organization_memberships (
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
--> statement-breakpoint
CREATE INDEX organization_memberships_user_id_idx ON organization_memberships(user_id);
--> statement-breakpoint
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name IN ('owner', 'admin', 'staff')),
  CONSTRAINT roles_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT roles_tenant_name_key UNIQUE (tenant_id, name)
);
--> statement-breakpoint
CREATE TABLE user_roles (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, user_id, role_id),
  CONSTRAINT user_roles_tenant_user_key UNIQUE (tenant_id, user_id),
  CONSTRAINT user_roles_membership_fkey FOREIGN KEY (tenant_id, user_id)
    REFERENCES organization_memberships(tenant_id, user_id) ON DELETE CASCADE,
  CONSTRAINT user_roles_role_fkey FOREIGN KEY (tenant_id, role_id)
    REFERENCES roles(tenant_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX user_roles_role_id_idx ON user_roles(tenant_id, role_id);
--> statement-breakpoint
CREATE FUNCTION organization_member(p_tenant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT EXISTS (
    SELECT 1 FROM organization_memberships
    WHERE tenant_id = p_tenant
      AND user_id = nullif(current_setting('app.user_id', true), '')
  );
END;
--> statement-breakpoint
CREATE FUNCTION organization_actor_role(p_tenant uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT r.name FROM user_roles ur JOIN roles r
    ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
  WHERE ur.tenant_id = p_tenant
    AND ur.user_id = nullif(current_setting('app.user_id', true), '');
END;
--> statement-breakpoint
CREATE FUNCTION organization_user_role(p_tenant uuid, p_user text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT r.name FROM user_roles ur JOIN roles r
    ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
  WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user
    AND organization_member(p_tenant);
END;
--> statement-breakpoint
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY organizations_select ON organizations FOR SELECT USING (
  id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(id)
);
--> statement-breakpoint
CREATE POLICY organizations_update ON organizations FOR UPDATE USING (
  id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(id) = 'owner'
) WITH CHECK (
  id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(id) = 'owner'
);
--> statement-breakpoint
CREATE POLICY memberships_select ON organization_memberships FOR SELECT USING (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id))
);
--> statement-breakpoint
CREATE POLICY memberships_insert ON organization_memberships FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY memberships_delete ON organization_memberships FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND (organization_actor_role(tenant_id) = 'owner' AND coalesce(organization_user_role(tenant_id, user_id), 'staff') IN ('admin', 'staff')
    OR organization_actor_role(tenant_id) = 'admin' AND organization_user_role(tenant_id, user_id) = 'staff')
);
--> statement-breakpoint
CREATE POLICY roles_select ON roles FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY user_roles_select ON user_roles FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY user_roles_insert ON user_roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = user_roles.tenant_id AND r.id = user_roles.role_id
    AND (organization_actor_role(user_roles.tenant_id) = 'owner' AND r.name IN ('admin', 'staff')
      OR organization_actor_role(user_roles.tenant_id) = 'admin' AND r.name = 'staff'))
);
--> statement-breakpoint
CREATE POLICY user_roles_delete ON user_roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND (organization_actor_role(tenant_id) = 'owner' AND organization_user_role(tenant_id, user_id) IN ('admin', 'staff')
    OR organization_actor_role(tenant_id) = 'admin' AND organization_user_role(tenant_id, user_id) = 'staff')
);
--> statement-breakpoint
CREATE FUNCTION audit_organization_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
  subject_id text;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_data := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_data := to_jsonb(NEW); END IF;
  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;
  IF diff <> '{}'::jsonb THEN
    IF TG_TABLE_NAME = 'organizations' THEN
      subject_id := coalesce(new_data ->> 'id', old_data ->> 'id');
    ELSE
      subject_id := coalesce(new_data ->> 'tenant_id', old_data ->> 'tenant_id')
        || ':' || coalesce(new_data ->> 'user_id', old_data ->> 'user_id');
    END IF;
    INSERT INTO data_audit_events(actor_id, entity_type, entity_id, operation, changes)
    VALUES (nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME, subject_id,
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER organizations_audit_changes AFTER INSERT OR UPDATE OR DELETE ON organizations
FOR EACH ROW EXECUTE FUNCTION audit_organization_change();
--> statement-breakpoint
CREATE TRIGGER memberships_audit_changes AFTER INSERT OR UPDATE OR DELETE ON organization_memberships
FOR EACH ROW EXECUTE FUNCTION audit_organization_change();
--> statement-breakpoint
CREATE TRIGGER user_roles_audit_changes AFTER INSERT OR UPDATE OR DELETE ON user_roles
FOR EACH ROW EXECUTE FUNCTION audit_organization_change();

--> statement-breakpoint

-- Baseline segment: 20261205233000_organization_onboarding
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by text NOT NULL REFERENCES "user"(id),
  created_at timestamp with time zone DEFAULT now(),
  revoked_at timestamp with time zone,
  expires_at timestamp with time zone NOT NULL,
  accepted_at timestamp with time zone,
  CONSTRAINT invitations_role_fkey FOREIGN KEY (tenant_id, role_id)
    REFERENCES roles(tenant_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY invitations_insert ON invitations FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND invited_by = nullif(current_setting('app.user_id', true), '')
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = invitations.tenant_id AND r.id = invitations.role_id
    AND (organization_actor_role(invitations.tenant_id) = 'owner' AND r.name IN ('admin', 'staff')
      OR organization_actor_role(invitations.tenant_id) = 'admin' AND r.name = 'staff'))
);
--> statement-breakpoint
CREATE FUNCTION create_organization(p_id uuid, p_name text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  INSERT INTO organizations(id, name) VALUES (p_id, p_name);
  INSERT INTO roles(tenant_id, name) VALUES (p_id, 'owner'), (p_id, 'admin'), (p_id, 'staff');
  INSERT INTO organization_memberships(tenant_id, user_id)
    VALUES (p_id, nullif(current_setting('app.user_id', true), ''));
  INSERT INTO user_roles(tenant_id, user_id, role_id)
    SELECT p_id, nullif(current_setting('app.user_id', true), ''), id
    FROM roles WHERE tenant_id = p_id AND name = 'owner';
  SELECT p_id;
END;
--> statement-breakpoint
CREATE FUNCTION accept_organization_invitation(p_hash text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  WITH accepted AS (
    UPDATE invitations i SET accepted_at = now()
    FROM "user" u
    WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
      AND u.id = nullif(current_setting('app.user_id', true), '')
      AND lower(u.email) = lower(i.email)
      AND NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.tenant_id = i.tenant_id AND m.user_id = u.id)
    RETURNING i.tenant_id, i.role_id, u.id AS user_id
  ), membership AS (
    INSERT INTO organization_memberships(tenant_id, user_id)
      SELECT tenant_id, user_id FROM accepted RETURNING tenant_id, user_id
  ), assigned AS (
    INSERT INTO user_roles(tenant_id, user_id, role_id)
      SELECT m.tenant_id, m.user_id, a.role_id FROM membership m JOIN accepted a USING (tenant_id, user_id)
      RETURNING tenant_id
  )
  SELECT tenant_id FROM assigned;
END;
--> statement-breakpoint
CREATE FUNCTION audit_onboarding_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
  subject_id text;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_data := to_jsonb(OLD) - 'token_hash'; END IF;
  IF TG_OP <> 'DELETE' THEN new_data := to_jsonb(NEW) - 'token_hash'; END IF;
  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;
  IF diff <> '{}'::jsonb THEN
    subject_id := coalesce(new_data ->> 'id', old_data ->> 'id');
    INSERT INTO data_audit_events(actor_id, entity_type, entity_id, operation, changes)
    VALUES (nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME, subject_id,
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invitations_audit_changes AFTER INSERT OR UPDATE OR DELETE ON invitations
FOR EACH ROW EXECUTE FUNCTION audit_onboarding_change();
--> statement-breakpoint
CREATE TRIGGER roles_audit_changes AFTER INSERT OR UPDATE OR DELETE ON roles
FOR EACH ROW EXECUTE FUNCTION audit_onboarding_change();
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format('ALTER FUNCTION audit_organization_change() SET search_path = pg_catalog, %I', current_schema());
  EXECUTE format('ALTER FUNCTION audit_onboarding_change() SET search_path = pg_catalog, %I', current_schema());
END;
$$;

--> statement-breakpoint

-- Baseline segment: 20261206000000_trails
CREATE TABLE multilingual_texts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  en text,
  fr text,
  CONSTRAINT multilingual_texts_tenant_id_id_key UNIQUE (tenant_id, id)
);
--> statement-breakpoint
CREATE TABLE trails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name_id uuid NOT NULL UNIQUE,
  parent_id uuid,
  difficulty text NOT NULL CONSTRAINT trails_difficulty_check CHECK (difficulty IN ('easy', 'moderate', 'hard', 'very_hard', 'extreme')),
  dogs_allowed boolean NOT NULL,
  bikes_allowed boolean NOT NULL,
  is_public boolean NOT NULL,
  geo_data jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT trails_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT trails_name_fkey FOREIGN KEY (tenant_id, name_id) REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT trails_parent_fkey FOREIGN KEY (tenant_id, parent_id) REFERENCES trails(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT trails_parent_check CHECK (parent_id IS NULL OR parent_id <> id)
);
--> statement-breakpoint
CREATE INDEX trails_parent_idx ON trails(tenant_id, parent_id);
--> statement-breakpoint
ALTER TABLE multilingual_texts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE trails ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY multilingual_texts_select ON multilingual_texts FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY multilingual_texts_insert ON multilingual_texts FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY multilingual_texts_update ON multilingual_texts FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) IN ('owner', 'admin')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trails_select ON trails FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY trails_insert ON trails FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trails_update ON trails FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) IN ('owner', 'admin')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE FUNCTION audit_trail_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_data := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_data := to_jsonb(NEW); END IF;
  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;
  IF diff <> '{}'::jsonb THEN
    INSERT INTO data_audit_events(actor_id, entity_type, entity_id, operation, changes)
    VALUES (nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME,
      coalesce(new_data ->> 'id', old_data ->> 'id'),
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trails_audit_changes AFTER INSERT OR UPDATE OR DELETE ON trails
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE TRIGGER multilingual_texts_audit_changes AFTER INSERT OR UPDATE OR DELETE ON multilingual_texts
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();

--> statement-breakpoint

-- Baseline segment: 20261206010000_report_options
CREATE TABLE trail_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name_id uuid NOT NULL UNIQUE,
  CONSTRAINT trail_statuses_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT trail_statuses_name_fkey FOREIGN KEY (tenant_id, name_id)
    REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX trail_statuses_name_id_idx ON trail_statuses(tenant_id, name_id);
--> statement-breakpoint
CREATE TABLE trail_condition_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name_id uuid NOT NULL UNIQUE,
  CONSTRAINT trail_condition_tags_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT trail_condition_tags_name_fkey FOREIGN KEY (tenant_id, name_id)
    REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX trail_condition_tags_name_id_idx ON trail_condition_tags(tenant_id, name_id);
--> statement-breakpoint
CREATE POLICY multilingual_texts_delete ON multilingual_texts FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
ALTER TABLE trail_statuses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE trail_condition_tags ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY trail_statuses_select ON trail_statuses FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY trail_statuses_insert ON trail_statuses FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trail_statuses_update ON trail_statuses FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trail_statuses_delete ON trail_statuses FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trail_condition_tags_select ON trail_condition_tags FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY trail_condition_tags_insert ON trail_condition_tags FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trail_condition_tags_update ON trail_condition_tags FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY trail_condition_tags_delete ON trail_condition_tags FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE TRIGGER trail_statuses_audit_changes AFTER INSERT OR UPDATE OR DELETE ON trail_statuses
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE TRIGGER trail_condition_tags_audit_changes AFTER INSERT OR UPDATE OR DELETE ON trail_condition_tags
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();

--> statement-breakpoint

-- Baseline segment: 20261206020000_custom_roles
-- Existing non-owner assignments and invitations cannot be mapped to custom
-- roles without granting permissions that the organization has not chosen.
DELETE FROM invitations WHERE accepted_at IS NULL;
--> statement-breakpoint
ALTER TABLE invitations ALTER COLUMN role_id DROP NOT NULL;
--> statement-breakpoint
UPDATE invitations SET role_id = NULL WHERE accepted_at IS NOT NULL AND role_id IN (SELECT id FROM roles WHERE name <> 'owner');
--> statement-breakpoint
DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name <> 'owner');
--> statement-breakpoint
DELETE FROM roles WHERE name <> 'owner';
--> statement-breakpoint
ALTER TABLE roles DROP CONSTRAINT roles_name_check;
--> statement-breakpoint
ALTER TABLE roles DROP CONSTRAINT roles_tenant_name_key;
--> statement-breakpoint
ALTER TABLE roles ALTER COLUMN name DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE roles
  ADD COLUMN name_id uuid UNIQUE,
  ADD COLUMN trails_create boolean NOT NULL DEFAULT false,
  ADD COLUMN trails_update boolean NOT NULL DEFAULT false,
  ADD COLUMN trails_delete boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_updates_create boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_updates_update boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_updates_delete boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_statuses_create boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_statuses_update boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_statuses_delete boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_tags_create boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_tags_update boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_tags_delete boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT roles_owner_or_custom_check CHECK (
    (name IS NOT DISTINCT FROM 'owner' AND name_id IS NULL) OR (name IS NULL AND name_id IS NOT NULL)
  ),
  ADD CONSTRAINT roles_name_fkey FOREIGN KEY (tenant_id, name_id)
    REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX roles_one_owner_per_tenant ON roles (tenant_id) WHERE name = 'owner';
--> statement-breakpoint
ALTER TABLE user_roles DROP CONSTRAINT user_roles_role_fkey;
--> statement-breakpoint
ALTER TABLE user_roles ADD CONSTRAINT user_roles_role_fkey FOREIGN KEY (tenant_id, role_id)
  REFERENCES roles(tenant_id, id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE invitations DROP CONSTRAINT invitations_role_fkey;
--> statement-breakpoint
ALTER TABLE invitations ADD CONSTRAINT invitations_role_fkey FOREIGN KEY (tenant_id, role_id)
  REFERENCES roles(tenant_id, id) ON DELETE RESTRICT;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION create_organization(p_id uuid, p_name text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  INSERT INTO organizations(id, name) VALUES (p_id, p_name);
  INSERT INTO roles(tenant_id, name) VALUES (p_id, 'owner');
  INSERT INTO organization_memberships(tenant_id, user_id)
    VALUES (p_id, nullif(current_setting('app.user_id', true), ''));
  INSERT INTO user_roles(tenant_id, user_id, role_id)
    SELECT p_id, nullif(current_setting('app.user_id', true), ''), id
    FROM roles WHERE tenant_id = p_id AND name = 'owner';
  SELECT p_id;
END;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION accept_organization_invitation(p_hash text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  WITH accepted AS (
    UPDATE invitations i SET accepted_at = now()
    FROM "user" u
    WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
      AND u.id = nullif(current_setting('app.user_id', true), '')
      AND lower(u.email) = lower(i.email)
      AND NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.tenant_id = i.tenant_id AND m.user_id = u.id)
    RETURNING i.tenant_id, i.role_id, u.id AS user_id
  ), membership AS (
    INSERT INTO organization_memberships(tenant_id, user_id)
      SELECT tenant_id, user_id FROM accepted RETURNING tenant_id, user_id
  ), assigned AS (
    INSERT INTO user_roles(tenant_id, user_id, role_id)
      SELECT m.tenant_id, m.user_id, a.role_id FROM membership m JOIN accepted a USING (tenant_id, user_id)
      WHERE a.role_id IS NOT NULL RETURNING tenant_id
  )
  SELECT tenant_id FROM membership;
END;
--> statement-breakpoint
CREATE FUNCTION organization_can(p_tenant uuid, p_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT coalesce((
    SELECT CASE WHEN r.name = 'owner' THEN p_permission IN (
      'trails_create', 'trails_update', 'trails_delete',
      'trail_condition_updates_create', 'trail_condition_updates_update', 'trail_condition_updates_delete',
      'trail_statuses_create', 'trail_statuses_update', 'trail_statuses_delete',
      'trail_condition_tags_create', 'trail_condition_tags_update', 'trail_condition_tags_delete'
    ) ELSE
      CASE p_permission
        WHEN 'trails_create' THEN r.trails_create WHEN 'trails_update' THEN r.trails_update
        WHEN 'trails_delete' THEN r.trails_delete WHEN 'trail_condition_updates_create' THEN r.trail_condition_updates_create
        WHEN 'trail_condition_updates_update' THEN r.trail_condition_updates_update WHEN 'trail_condition_updates_delete' THEN r.trail_condition_updates_delete
        WHEN 'trail_statuses_create' THEN r.trail_statuses_create WHEN 'trail_statuses_update' THEN r.trail_statuses_update
        WHEN 'trail_statuses_delete' THEN r.trail_statuses_delete WHEN 'trail_condition_tags_create' THEN r.trail_condition_tags_create
        WHEN 'trail_condition_tags_update' THEN r.trail_condition_tags_update WHEN 'trail_condition_tags_delete' THEN r.trail_condition_tags_delete
        ELSE false END END
    FROM organization_memberships m JOIN user_roles ur USING (tenant_id, user_id)
    JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
    WHERE m.tenant_id = p_tenant AND m.user_id = nullif(current_setting('app.user_id', true), '')
  ), false);
END;
--> statement-breakpoint
DROP POLICY memberships_insert ON organization_memberships;
--> statement-breakpoint
CREATE POLICY memberships_insert ON organization_memberships FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner');
--> statement-breakpoint
DROP POLICY memberships_delete ON organization_memberships;
--> statement-breakpoint
CREATE POLICY memberships_delete ON organization_memberships FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'members_manage')
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner');
--> statement-breakpoint
CREATE POLICY roles_insert ON roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL);
--> statement-breakpoint
CREATE POLICY roles_update ON roles FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL);
--> statement-breakpoint
CREATE POLICY roles_delete ON roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL);
--> statement-breakpoint
DROP POLICY user_roles_insert ON user_roles;
--> statement-breakpoint
CREATE POLICY user_roles_insert ON user_roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner'
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = user_roles.tenant_id AND r.id = user_roles.role_id AND r.name IS NULL));
--> statement-breakpoint
DROP POLICY user_roles_delete ON user_roles;
--> statement-breakpoint
CREATE POLICY user_roles_delete ON user_roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner'
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner');
--> statement-breakpoint
DROP POLICY invitations_insert ON invitations;
--> statement-breakpoint
CREATE POLICY invitations_insert ON invitations FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'members_manage')
  AND invited_by = nullif(current_setting('app.user_id', true), '')
  AND (role_id IS NULL OR (organization_can(tenant_id, 'roles_assign') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = invitations.tenant_id AND r.id = invitations.role_id AND r.name IS NULL))));
--> statement-breakpoint
CREATE POLICY invitations_select ON invitations FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (organization_can(tenant_id, 'members_manage') OR organization_can(tenant_id, 'roles_manage')));
--> statement-breakpoint
CREATE POLICY invitations_delete ON invitations FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage')
  AND (accepted_at IS NOT NULL OR expires_at <= now()));
--> statement-breakpoint
CREATE FUNCTION revoke_organization_invitation(p_tenant uuid, p_invitation uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  WITH revoked AS (
    UPDATE invitations SET revoked_at = now(), role_id = NULL
    WHERE tenant_id = p_tenant AND id = p_invitation
      AND p_tenant = nullif(current_setting('app.tenant_id', true), '')::uuid
      AND organization_can(p_tenant, 'members_manage')
      AND accepted_at IS NULL AND revoked_at IS NULL
    RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM revoked);
END;
--> statement-breakpoint
CREATE FUNCTION inspect_organization_invitation(p_hash text)
RETURNS TABLE(organization_name text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT o.name, CASE WHEN i.accepted_at IS NOT NULL THEN 'accepted'
    WHEN i.revoked_at IS NOT NULL THEN 'revoked'
    WHEN i.expires_at <= now() THEN 'expired' ELSE 'pending' END
  FROM invitations i JOIN organizations o ON o.id = i.tenant_id
  WHERE i.token_hash = p_hash;
END;
--> statement-breakpoint
CREATE FUNCTION decline_organization_invitation(p_hash text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  WITH declined AS (
    UPDATE invitations i SET revoked_at = now(), role_id = NULL
    FROM "user" u
    WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL
      AND i.expires_at > now() AND u.id = nullif(current_setting('app.user_id', true), '')
      AND lower(u.email) = lower(i.email)
    RETURNING i.id
  )
  SELECT EXISTS (SELECT 1 FROM declined);
END;
--> statement-breakpoint
DROP POLICY trails_insert ON trails;
--> statement-breakpoint
CREATE POLICY trails_insert ON trails FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trails_create'));
--> statement-breakpoint
DROP POLICY trails_update ON trails;
--> statement-breakpoint
CREATE POLICY trails_update ON trails FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND archived_at IS NULL
  AND (organization_can(tenant_id, 'trails_update') OR organization_can(tenant_id, 'trails_delete'))
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND ((archived_at IS NULL AND organization_can(tenant_id, 'trails_update'))
    OR (archived_at IS NOT NULL AND organization_can(tenant_id, 'trails_delete'))));
--> statement-breakpoint
DROP POLICY trail_statuses_insert ON trail_statuses;
--> statement-breakpoint
CREATE POLICY trail_statuses_insert ON trail_statuses FOR INSERT WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_statuses_create'));
--> statement-breakpoint
DROP POLICY trail_statuses_update ON trail_statuses;
--> statement-breakpoint
CREATE POLICY trail_statuses_update ON trail_statuses FOR UPDATE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_statuses_update'))
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_statuses_update'));
--> statement-breakpoint
DROP POLICY trail_statuses_delete ON trail_statuses;
--> statement-breakpoint
CREATE POLICY trail_statuses_delete ON trail_statuses FOR DELETE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_statuses_delete'));
--> statement-breakpoint
DROP POLICY trail_condition_tags_insert ON trail_condition_tags;
--> statement-breakpoint
CREATE POLICY trail_condition_tags_insert ON trail_condition_tags FOR INSERT WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_condition_tags_create'));
--> statement-breakpoint
DROP POLICY trail_condition_tags_update ON trail_condition_tags;
--> statement-breakpoint
CREATE POLICY trail_condition_tags_update ON trail_condition_tags FOR UPDATE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_condition_tags_update'))
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_condition_tags_update'));
--> statement-breakpoint
DROP POLICY trail_condition_tags_delete ON trail_condition_tags;
--> statement-breakpoint
CREATE POLICY trail_condition_tags_delete ON trail_condition_tags FOR DELETE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_condition_tags_delete'));
--> statement-breakpoint
DROP POLICY multilingual_texts_insert ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_insert ON multilingual_texts FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND (organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trails_create')
    OR organization_can(tenant_id, 'trail_statuses_create') OR organization_can(tenant_id, 'trail_condition_tags_create')));
--> statement-breakpoint
DROP POLICY multilingual_texts_update ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_update ON multilingual_texts FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (
    organization_actor_role(tenant_id) = 'owner'
    OR (organization_can(tenant_id, 'trails_update') AND EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = multilingual_texts.tenant_id AND t.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'trail_statuses_update') AND EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = multilingual_texts.tenant_id AND s.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'trail_condition_tags_update') AND EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = multilingual_texts.tenant_id AND c.name_id = multilingual_texts.id))
  )
) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id));
--> statement-breakpoint
DROP POLICY IF EXISTS multilingual_texts_delete ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_delete ON multilingual_texts FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (
    organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trail_statuses_delete') OR organization_can(tenant_id, 'trail_condition_tags_delete')));

--> statement-breakpoint

-- Baseline segment: 20261206030000_trail_condition_reports
CREATE TABLE scheduled_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence bigint GENERATED ALWAYS AS IDENTITY NOT NULL UNIQUE,
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trail_id uuid NOT NULL,
  status_id uuid,
  reset_condition_tags boolean NOT NULL DEFAULT false,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  description text,
  effective_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  applied_at timestamp with time zone,
  CONSTRAINT scheduled_actions_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT scheduled_actions_tenant_id_id_trail_id_key UNIQUE (tenant_id, id, trail_id),
  CONSTRAINT scheduled_actions_trail_fkey FOREIGN KEY (tenant_id, trail_id)
    REFERENCES trails(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT scheduled_actions_status_fkey FOREIGN KEY (tenant_id, status_id)
    REFERENCES trail_statuses(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX scheduled_actions_due_idx ON scheduled_actions(tenant_id, applied_at, effective_at);
--> statement-breakpoint
CREATE INDEX scheduled_actions_trail_order_idx ON scheduled_actions(tenant_id, trail_id, effective_at, sequence);
--> statement-breakpoint
CREATE INDEX scheduled_actions_status_id_idx ON scheduled_actions(tenant_id, status_id);
--> statement-breakpoint
CREATE INDEX scheduled_actions_author_id_idx ON scheduled_actions(tenant_id, author_id);
--> statement-breakpoint
CREATE TABLE scheduled_action_tags (
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  action_id uuid NOT NULL,
  condition_tag_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('add', 'remove')),
  PRIMARY KEY (tenant_id, action_id, condition_tag_id),
  CONSTRAINT scheduled_action_tags_action_fkey FOREIGN KEY (tenant_id, action_id)
    REFERENCES scheduled_actions(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT scheduled_action_tags_tag_fkey FOREIGN KEY (tenant_id, condition_tag_id)
    REFERENCES trail_condition_tags(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX scheduled_action_tags_tag_id_idx ON scheduled_action_tags(tenant_id, condition_tag_id);
--> statement-breakpoint
CREATE TABLE trail_condition_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trail_id uuid NOT NULL,
  action_id uuid NOT NULL UNIQUE,
  status_id uuid NOT NULL,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  effective_at timestamp with time zone NOT NULL,
  description text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT trail_condition_updates_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT trail_condition_updates_trail_fkey FOREIGN KEY (tenant_id, trail_id)
    REFERENCES trails(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT trail_condition_updates_action_fkey FOREIGN KEY (tenant_id, action_id, trail_id)
    REFERENCES scheduled_actions(tenant_id, id, trail_id) ON DELETE CASCADE,
  CONSTRAINT trail_condition_updates_status_fkey FOREIGN KEY (tenant_id, status_id)
    REFERENCES trail_statuses(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX trail_condition_updates_trail_effective_at_idx ON trail_condition_updates(tenant_id, trail_id, effective_at);
--> statement-breakpoint
CREATE INDEX trail_condition_updates_status_id_idx ON trail_condition_updates(tenant_id, status_id);
--> statement-breakpoint
CREATE INDEX trail_condition_updates_author_id_idx ON trail_condition_updates(tenant_id, author_id);
--> statement-breakpoint
CREATE TABLE trail_condition_update_tags (
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  condition_update_id uuid NOT NULL,
  condition_tag_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, condition_update_id, condition_tag_id),
  CONSTRAINT trail_condition_update_tags_update_fkey FOREIGN KEY (tenant_id, condition_update_id)
    REFERENCES trail_condition_updates(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT trail_condition_update_tags_tag_fkey FOREIGN KEY (tenant_id, condition_tag_id)
    REFERENCES trail_condition_tags(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX trail_condition_update_tags_tag_id_idx ON trail_condition_update_tags(tenant_id, condition_tag_id);
--> statement-breakpoint
ALTER TABLE scheduled_actions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE scheduled_action_tags ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE trail_condition_updates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE trail_condition_update_tags ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY scheduled_actions_select ON scheduled_actions FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY scheduled_actions_insert ON scheduled_actions FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_create')
  AND author_id = nullif(current_setting('app.user_id', true), '')
  AND applied_at IS NOT NULL AND effective_at <= applied_at AND applied_at <= clock_timestamp()
  AND status_id IS NOT NULL
);
--> statement-breakpoint
CREATE POLICY scheduled_actions_update ON scheduled_actions FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_update')
  AND applied_at IS NULL AND effective_at > now()
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_update')
  AND applied_at IS NULL AND effective_at > now()
);
--> statement-breakpoint
CREATE POLICY scheduled_actions_delete ON scheduled_actions FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_delete')
  AND applied_at IS NULL AND effective_at > now()
);
--> statement-breakpoint
CREATE POLICY scheduled_action_tags_select ON scheduled_action_tags FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY scheduled_action_tags_insert ON scheduled_action_tags FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
  AND (
    (organization_can(tenant_id, 'trail_condition_updates_create') AND
      EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = scheduled_action_tags.tenant_id
        AND a.id = scheduled_action_tags.action_id
        AND a.author_id = nullif(current_setting('app.user_id', true), '')
        AND a.created_at = transaction_timestamp()))
    OR (organization_can(tenant_id, 'trail_condition_updates_update') AND
      EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = scheduled_action_tags.tenant_id
        AND a.id = scheduled_action_tags.action_id AND a.applied_at IS NULL AND a.effective_at > now()))
  )
);
--> statement-breakpoint
CREATE POLICY scheduled_action_tags_delete ON scheduled_action_tags FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_update')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = scheduled_action_tags.tenant_id
    AND a.id = scheduled_action_tags.action_id AND a.applied_at IS NULL AND a.effective_at > now())
);
--> statement-breakpoint
CREATE POLICY trail_condition_updates_select ON trail_condition_updates FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY trail_condition_updates_insert ON trail_condition_updates FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_create')
  AND author_id = nullif(current_setting('app.user_id', true), '')
  AND effective_at <= clock_timestamp()
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = trail_condition_updates.tenant_id
    AND a.id = trail_condition_updates.action_id AND a.applied_at IS NOT NULL AND a.effective_at = trail_condition_updates.effective_at)
);
--> statement-breakpoint
CREATE POLICY trail_condition_updates_update ON trail_condition_updates FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_update')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = trail_condition_updates.tenant_id
    AND a.id = trail_condition_updates.action_id AND a.applied_at IS NULL AND a.effective_at > now())
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_update')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = trail_condition_updates.tenant_id
    AND a.id = trail_condition_updates.action_id AND a.applied_at IS NULL AND a.effective_at > now())
);
--> statement-breakpoint
CREATE POLICY trail_condition_updates_delete ON trail_condition_updates FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_delete')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = trail_condition_updates.tenant_id
    AND a.id = trail_condition_updates.action_id AND a.applied_at IS NULL AND a.effective_at > now())
);
--> statement-breakpoint
CREATE POLICY trail_condition_update_tags_select ON trail_condition_update_tags FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY trail_condition_update_tags_insert ON trail_condition_update_tags FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
  AND (
    (organization_can(tenant_id, 'trail_condition_updates_create') AND
      EXISTS (
        SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
        WHERE r.tenant_id = trail_condition_update_tags.tenant_id AND r.id = trail_condition_update_tags.condition_update_id
          AND r.author_id = nullif(current_setting('app.user_id', true), '')
          AND r.created_at = transaction_timestamp() AND a.created_at = transaction_timestamp()
      ))
    OR (organization_can(tenant_id, 'trail_condition_updates_update') AND
      EXISTS (
        SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
        WHERE r.tenant_id = trail_condition_update_tags.tenant_id AND r.id = trail_condition_update_tags.condition_update_id
          AND a.applied_at IS NULL AND a.effective_at > now()
      ))
  )
);
--> statement-breakpoint
CREATE POLICY trail_condition_update_tags_delete ON trail_condition_update_tags FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_update')
  AND EXISTS (
    SELECT 1 FROM trail_condition_updates r JOIN scheduled_actions a ON a.tenant_id = r.tenant_id AND a.id = r.action_id
    WHERE r.tenant_id = trail_condition_update_tags.tenant_id AND r.id = trail_condition_update_tags.condition_update_id
      AND a.applied_at IS NULL AND a.effective_at > now()
  )
);
--> statement-breakpoint
CREATE TRIGGER scheduled_actions_audit_changes AFTER INSERT OR UPDATE OR DELETE ON scheduled_actions
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE TRIGGER trail_condition_updates_audit_changes AFTER INSERT OR UPDATE OR DELETE ON trail_condition_updates
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE FUNCTION audit_condition_tag_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
  subject_id text;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_data := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_data := to_jsonb(NEW); END IF;
  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;
  IF diff <> '{}'::jsonb THEN
    subject_id := concat_ws(':',
      coalesce(new_data ->> 'tenant_id', old_data ->> 'tenant_id'),
      coalesce(new_data ->> 'condition_update_id', new_data ->> 'action_id',
        old_data ->> 'condition_update_id', old_data ->> 'action_id'),
      coalesce(new_data ->> 'condition_tag_id', old_data ->> 'condition_tag_id'));
    INSERT INTO data_audit_events(actor_id, entity_type, entity_id, operation, changes)
    VALUES (nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME, subject_id,
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trail_condition_update_tags_audit_changes AFTER INSERT OR UPDATE OR DELETE ON trail_condition_update_tags
FOR EACH ROW EXECUTE FUNCTION audit_condition_tag_change();
--> statement-breakpoint
CREATE TRIGGER scheduled_action_tags_audit_changes AFTER INSERT OR UPDATE OR DELETE ON scheduled_action_tags
FOR EACH ROW EXECUTE FUNCTION audit_condition_tag_change();
--> statement-breakpoint
CREATE FUNCTION get_public_trail_condition_update(p_trail_id uuid)
RETURNS TABLE (
  "trailId" uuid,
  "trailEn" text,
  "trailFr" text,
  "effectiveAt" timestamp with time zone,
  "statusEn" text,
  "statusFr" text,
  "conditionTags" jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT t.id, tn.en, tn.fr, r.effective_at, sn.en, sn.fr,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('en', cn.en, 'fr', cn.fr)
        ORDER BY lower(coalesce(cn.en, cn.fr)), c.id)
      FROM trail_condition_update_tags rc
      JOIN trail_condition_tags c ON c.tenant_id = rc.tenant_id AND c.id = rc.condition_tag_id
      JOIN multilingual_texts cn ON cn.tenant_id = c.tenant_id AND cn.id = c.name_id
      WHERE rc.tenant_id = r.tenant_id AND rc.condition_update_id = r.id
    ), '[]'::jsonb)
  FROM trails t
  JOIN multilingual_texts tn ON tn.tenant_id = t.tenant_id AND tn.id = t.name_id
  LEFT JOIN LATERAL (
    SELECT latest.* FROM trail_condition_updates latest
    JOIN scheduled_actions action ON action.tenant_id = latest.tenant_id AND action.id = latest.action_id
    WHERE latest.tenant_id = t.tenant_id AND latest.trail_id = t.id
      AND latest.effective_at <= now() AND action.applied_at IS NOT NULL
    ORDER BY latest.effective_at DESC, action.sequence DESC
    LIMIT 1
  ) r ON true
  LEFT JOIN trail_statuses s ON s.tenant_id = r.tenant_id AND s.id = r.status_id
  LEFT JOIN multilingual_texts sn ON sn.tenant_id = s.tenant_id AND sn.id = s.name_id
  WHERE t.id = p_trail_id AND t.is_public AND t.archived_at IS NULL;
END;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION get_public_trail_condition_update(uuid) TO PUBLIC;

--> statement-breakpoint

-- Baseline segment: 20261206040000_displays
ALTER TABLE roles
  ADD COLUMN trails_read boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_updates_read boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_statuses_read boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_condition_tags_read boolean NOT NULL DEFAULT false,
  ADD COLUMN displays_read boolean NOT NULL DEFAULT false,
  ADD COLUMN displays_create boolean NOT NULL DEFAULT false,
  ADD COLUMN displays_update boolean NOT NULL DEFAULT false,
  ADD COLUMN displays_delete boolean NOT NULL DEFAULT false,
  ADD COLUMN roles_assign boolean NOT NULL DEFAULT false,
  ADD COLUMN roles_manage boolean NOT NULL DEFAULT false,
  ADD COLUMN members_manage boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_reports_create boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_reports_read boolean NOT NULL DEFAULT false,
  ADD COLUMN trail_reports_mark_unreliable boolean NOT NULL DEFAULT false,
  ADD COLUMN public_permissions_manage boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE FUNCTION normalize_owner_permissions() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.name = 'owner' THEN
    NEW.trails_read := true;
    NEW.trails_create := true; NEW.trails_update := true; NEW.trails_delete := true;
    NEW.trail_condition_updates_read := true;
    NEW.trail_condition_updates_create := true; NEW.trail_condition_updates_update := true; NEW.trail_condition_updates_delete := true;
    IF to_jsonb(NEW) ?& ARRAY['trail_statuses_create', 'trail_statuses_update', 'trail_statuses_delete',
      'trail_condition_tags_create', 'trail_condition_tags_update', 'trail_condition_tags_delete'] THEN
      NEW.trail_statuses_read := true;
      NEW.trail_statuses_create := true; NEW.trail_statuses_update := true; NEW.trail_statuses_delete := true;
      NEW.trail_condition_tags_read := true;
      NEW.trail_condition_tags_create := true; NEW.trail_condition_tags_update := true; NEW.trail_condition_tags_delete := true;
    ELSIF to_jsonb(NEW) ?& ARRAY['statuses_create', 'statuses_update', 'statuses_delete',
      'comments_create', 'comments_update', 'comments_delete'] THEN
      NEW.statuses_create := true; NEW.statuses_update := true; NEW.statuses_delete := true;
      NEW.comments_create := true; NEW.comments_update := true; NEW.comments_delete := true;
    ELSE
      RAISE EXCEPTION 'Unsupported owner permission schema';
    END IF;
    NEW.displays_read := true; NEW.displays_create := true; NEW.displays_update := true; NEW.displays_delete := true;
    NEW.roles_assign := true;
    NEW.roles_manage := true; NEW.members_manage := true;
    NEW.trail_reports_create := true; NEW.trail_reports_read := true;
    NEW.trail_reports_mark_unreliable := true; NEW.public_permissions_manage := true;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER roles_normalize_owner_permissions BEFORE INSERT OR UPDATE ON roles
FOR EACH ROW EXECUTE FUNCTION normalize_owner_permissions();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION organization_can(p_tenant uuid, p_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT coalesce((
    SELECT CASE WHEN r.name = 'owner' THEN p_permission IN (
      'trails_read', 'trails_create', 'trails_update', 'trails_delete',
      'trail_condition_updates_read', 'trail_condition_updates_create', 'trail_condition_updates_update', 'trail_condition_updates_delete',
      'trail_statuses_read', 'trail_statuses_create', 'trail_statuses_update', 'trail_statuses_delete',
      'trail_condition_tags_read', 'trail_condition_tags_create', 'trail_condition_tags_update', 'trail_condition_tags_delete',
      'displays_read', 'displays_create', 'displays_update', 'displays_delete', 'roles_assign', 'roles_manage', 'members_manage',
      'trail_reports_create', 'trail_reports_read', 'trail_reports_mark_unreliable', 'public_permissions_manage'
    ) ELSE
      CASE p_permission
        WHEN 'trails_read' THEN r.trails_read OR r.trails_create OR r.trails_update OR r.trails_delete
        WHEN 'trails_create' THEN r.trails_create WHEN 'trails_update' THEN r.trails_update
        WHEN 'trails_delete' THEN r.trails_delete WHEN 'trail_condition_updates_create' THEN r.trail_condition_updates_create
        WHEN 'trail_condition_updates_read' THEN r.trail_condition_updates_read OR r.trail_condition_updates_create
          OR r.trail_condition_updates_update OR r.trail_condition_updates_delete
        WHEN 'trail_condition_updates_update' THEN r.trail_condition_updates_update WHEN 'trail_condition_updates_delete' THEN r.trail_condition_updates_delete
        WHEN 'trail_statuses_read' THEN r.trail_statuses_read OR r.trail_statuses_create OR r.trail_statuses_update OR r.trail_statuses_delete
        WHEN 'trail_statuses_create' THEN r.trail_statuses_create WHEN 'trail_statuses_update' THEN r.trail_statuses_update
        WHEN 'trail_statuses_delete' THEN r.trail_statuses_delete WHEN 'trail_condition_tags_create' THEN r.trail_condition_tags_create
        WHEN 'trail_condition_tags_read' THEN r.trail_condition_tags_read OR r.trail_condition_tags_create
          OR r.trail_condition_tags_update OR r.trail_condition_tags_delete
        WHEN 'trail_condition_tags_update' THEN r.trail_condition_tags_update WHEN 'trail_condition_tags_delete' THEN r.trail_condition_tags_delete
        WHEN 'displays_read' THEN r.displays_read OR r.displays_create OR r.displays_update OR r.displays_delete
        WHEN 'displays_create' THEN r.displays_create WHEN 'displays_update' THEN r.displays_update
        WHEN 'displays_delete' THEN r.displays_delete WHEN 'roles_assign' THEN r.roles_assign
        WHEN 'roles_manage' THEN r.roles_manage WHEN 'members_manage' THEN r.members_manage
        WHEN 'trail_reports_create' THEN r.trail_reports_create
        WHEN 'trail_reports_read' THEN r.trail_reports_read OR r.trail_reports_create OR r.trail_reports_mark_unreliable
        WHEN 'trail_reports_mark_unreliable' THEN r.trail_reports_mark_unreliable
        WHEN 'public_permissions_manage' THEN r.public_permissions_manage
        ELSE false END END
    FROM organization_memberships m JOIN user_roles ur USING (tenant_id, user_id)
    JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
    WHERE m.tenant_id = p_tenant AND m.user_id = nullif(current_setting('app.user_id', true), '')
  ), false);
END;
--> statement-breakpoint
DROP POLICY trails_select ON trails;
--> statement-breakpoint
CREATE POLICY trails_select ON trails FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trails_read')
);
--> statement-breakpoint
DROP POLICY trail_statuses_select ON trail_statuses;
--> statement-breakpoint
CREATE POLICY trail_statuses_select ON trail_statuses FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_statuses_read')
);
--> statement-breakpoint
DROP POLICY trail_condition_tags_select ON trail_condition_tags;
--> statement-breakpoint
CREATE POLICY trail_condition_tags_select ON trail_condition_tags FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_tags_read')
);
--> statement-breakpoint
DROP POLICY scheduled_actions_select ON scheduled_actions;
--> statement-breakpoint
CREATE POLICY scheduled_actions_select ON scheduled_actions FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_read')
);
--> statement-breakpoint
DROP POLICY scheduled_action_tags_select ON scheduled_action_tags;
--> statement-breakpoint
CREATE POLICY scheduled_action_tags_select ON scheduled_action_tags FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_read')
);
--> statement-breakpoint
DROP POLICY trail_condition_updates_select ON trail_condition_updates;
--> statement-breakpoint
CREATE POLICY trail_condition_updates_select ON trail_condition_updates FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_read')
);
--> statement-breakpoint
DROP POLICY trail_condition_update_tags_select ON trail_condition_update_tags;
--> statement-breakpoint
CREATE POLICY trail_condition_update_tags_select ON trail_condition_update_tags FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trail_condition_updates_read')
);
--> statement-breakpoint
CREATE FUNCTION organization_can_grant_permissions(p_tenant uuid, p_values jsonb) RETURNS boolean
LANGUAGE sql STABLE
BEGIN ATOMIC
  SELECT organization_member(p_tenant)
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_each(p_values) AS entry(key, value)
      WHERE jsonb_typeof(entry.value) = 'boolean' AND entry.value = 'true'::jsonb
        AND NOT organization_can(p_tenant, entry.key)
    );
END;
--> statement-breakpoint
CREATE FUNCTION organization_role_edit_allowed(p_tenant uuid, p_role uuid, p_values jsonb) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT NOT EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
    WHERE ur.tenant_id = p_tenant AND ur.user_id = nullif(current_setting('app.user_id', true), '')
      AND ur.role_id = p_role
      AND EXISTS (
        SELECT 1 FROM jsonb_each(to_jsonb(r)) entry(key, value)
        WHERE jsonb_typeof(entry.value) = 'boolean' AND entry.value IS DISTINCT FROM p_values -> entry.key
      )
  );
END;
--> statement-breakpoint
CREATE FUNCTION organization_owner_count(p_tenant uuid) RETURNS bigint
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT count(*) FROM user_roles ur JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
  WHERE ur.tenant_id = p_tenant AND r.name = 'owner';
END;
--> statement-breakpoint
CREATE FUNCTION protect_last_organization_owner() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF organization_user_role_for_guard(OLD.tenant_id, OLD.role_id) AND
      (TG_OP = 'DELETE' OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
        OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.role_id IS DISTINCT FROM OLD.role_id) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(OLD.tenant_id::text, 0));
    IF organization_exists_for_owner_guard(OLD.tenant_id) AND organization_owner_count(OLD.tenant_id) <= 1 THEN
      RAISE EXCEPTION 'Cannot remove the last organization owner' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION organization_user_role_for_guard(p_tenant uuid, p_role uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT EXISTS (SELECT 1 FROM roles WHERE tenant_id = p_tenant AND id = p_role AND name = 'owner');
END;
--> statement-breakpoint
CREATE FUNCTION organization_exists_for_owner_guard(p_tenant uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT EXISTS (SELECT 1 FROM organizations WHERE id = p_tenant);
END;
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format('ALTER FUNCTION protect_last_organization_owner() SET search_path = pg_catalog, %I', current_schema());
END;
$$;
--> statement-breakpoint
CREATE TRIGGER user_roles_protect_last_owner BEFORE UPDATE OR DELETE ON user_roles
FOR EACH ROW EXECUTE FUNCTION protect_last_organization_owner();
--> statement-breakpoint
DROP POLICY roles_insert ON roles;
--> statement-breakpoint
CREATE POLICY roles_insert ON roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_manage') AND name IS NULL
  AND organization_can_grant_permissions(tenant_id, to_jsonb(roles)));
--> statement-breakpoint
DROP POLICY roles_update ON roles;
--> statement-breakpoint
CREATE POLICY roles_update ON roles FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_manage') AND name IS NULL
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_manage') AND name IS NULL
  AND organization_can_grant_permissions(tenant_id, to_jsonb(roles))
  AND organization_role_edit_allowed(tenant_id, id, to_jsonb(roles)));
--> statement-breakpoint
DROP POLICY invitations_insert ON invitations;
--> statement-breakpoint
CREATE POLICY invitations_insert ON invitations FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'members_manage')
  AND invited_by = nullif(current_setting('app.user_id', true), '')
  AND (role_id IS NULL OR (organization_can(tenant_id, 'roles_assign') AND EXISTS (
    SELECT 1 FROM roles r WHERE r.tenant_id = invitations.tenant_id AND r.id = invitations.role_id
      AND r.name IS NULL AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r))))));
--> statement-breakpoint
DROP POLICY user_roles_insert ON user_roles;
--> statement-breakpoint
CREATE POLICY user_roles_insert ON user_roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND user_id <> nullif(current_setting('app.user_id', true), '')
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = user_roles.tenant_id AND r.id = user_roles.role_id
    AND (r.name IS NULL OR organization_actor_role(tenant_id) = 'owner')
    AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r))));
--> statement-breakpoint
DROP POLICY user_roles_delete ON user_roles;
--> statement-breakpoint
CREATE POLICY user_roles_delete ON user_roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND (organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner' OR organization_actor_role(tenant_id) = 'owner'));
--> statement-breakpoint
CREATE POLICY user_roles_update ON user_roles FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND (organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner' OR organization_actor_role(tenant_id) = 'owner')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = user_roles.tenant_id AND r.id = user_roles.role_id
    AND (r.name IS NULL OR (organization_actor_role(user_roles.tenant_id) = 'owner'
      AND (user_roles.user_id <> nullif(current_setting('app.user_id', true), '')
        OR organization_user_role(user_roles.tenant_id, user_roles.user_id) = 'owner')))
    AND organization_can_grant_permissions(r.tenant_id, to_jsonb(r))));
--> statement-breakpoint
DROP POLICY memberships_delete ON organization_memberships;
--> statement-breakpoint
CREATE POLICY memberships_delete ON organization_memberships FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'members_manage')
  AND (organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner' OR organization_actor_role(tenant_id) = 'owner'));
--> statement-breakpoint
CREATE TABLE displays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  show_status boolean NOT NULL,
  show_comments boolean NOT NULL,
  show_description boolean NOT NULL,
  show_last_updated boolean NOT NULL,
  show_difficulty boolean NOT NULL,
  show_dogs_allowed boolean NOT NULL,
  show_bikes_allowed boolean NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT displays_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT displays_tenant_id_name_key UNIQUE (tenant_id, name),
  CONSTRAINT displays_name_check CHECK (btrim(name) <> '' AND char_length(name) <= 120)
);
--> statement-breakpoint
CREATE TABLE display_trails (
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  display_id uuid NOT NULL,
  trail_id uuid NOT NULL,
  position integer NOT NULL,
  PRIMARY KEY (tenant_id, display_id, trail_id),
  CONSTRAINT display_trails_display_fkey FOREIGN KEY (tenant_id, display_id)
    REFERENCES displays(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT display_trails_trail_fkey FOREIGN KEY (tenant_id, trail_id)
    REFERENCES trails(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT display_trails_position_check CHECK (position >= 0)
);
--> statement-breakpoint
CREATE INDEX display_trails_trail_id_idx ON display_trails(tenant_id, trail_id);
--> statement-breakpoint
CREATE INDEX display_trails_order_idx ON display_trails(tenant_id, display_id, position);
--> statement-breakpoint
ALTER TABLE displays ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE display_trails ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY displays_select ON displays FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
DROP POLICY displays_select ON displays;
--> statement-breakpoint
CREATE POLICY displays_select ON displays FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'displays_read')
);
--> statement-breakpoint
CREATE POLICY displays_insert ON displays FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'displays_create')
);
--> statement-breakpoint
CREATE POLICY displays_update ON displays FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'displays_update')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'displays_update')
);
--> statement-breakpoint
CREATE POLICY displays_delete ON displays FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'displays_delete')
);
--> statement-breakpoint
CREATE POLICY display_trails_select ON display_trails FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
DROP POLICY display_trails_select ON display_trails;
--> statement-breakpoint
CREATE POLICY display_trails_select ON display_trails FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'displays_read')
);
--> statement-breakpoint
CREATE POLICY display_trails_insert ON display_trails FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
  AND organization_can(tenant_id, 'trails_read')
  AND (organization_can(tenant_id, 'displays_create') OR organization_can(tenant_id, 'displays_update'))
);
--> statement-breakpoint
CREATE POLICY display_trails_update ON display_trails FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trails_read')
  AND organization_can(tenant_id, 'displays_update')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trails_read')
  AND organization_can(tenant_id, 'displays_update')
);
--> statement-breakpoint
CREATE POLICY display_trails_delete ON display_trails FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'trails_read')
  AND organization_can(tenant_id, 'displays_update')
);
--> statement-breakpoint
CREATE TRIGGER displays_audit_changes AFTER INSERT OR UPDATE OR DELETE ON displays
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE FUNCTION audit_display_trail_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_data jsonb := '{}'::jsonb;
  new_data jsonb := '{}'::jsonb;
  diff jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_data := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_data := to_jsonb(NEW); END IF;
  SELECT coalesce(jsonb_object_agg(key,
    CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_object('after', new_data -> key)
      WHEN TG_OP = 'DELETE' THEN jsonb_build_object('before', old_data -> key)
      ELSE jsonb_build_object('before', old_data -> key, 'after', new_data -> key)
    END), '{}'::jsonb)
  INTO diff FROM jsonb_object_keys(old_data || new_data) AS keys(key)
  WHERE TG_OP <> 'UPDATE' OR old_data -> key IS DISTINCT FROM new_data -> key;
  IF diff <> '{}'::jsonb THEN
    INSERT INTO data_audit_events(actor_id, entity_type, entity_id, operation, changes)
    VALUES (nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME,
      concat_ws(':', coalesce(new_data ->> 'tenant_id', old_data ->> 'tenant_id'),
        coalesce(new_data ->> 'display_id', old_data ->> 'display_id'),
        coalesce(new_data ->> 'trail_id', old_data ->> 'trail_id')),
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER display_trails_audit_changes AFTER INSERT OR UPDATE OR DELETE ON display_trails
FOR EACH ROW EXECUTE FUNCTION audit_display_trail_change();

--> statement-breakpoint

-- Baseline segment: 20261206050000_display_public_ids
ALTER TABLE displays
  ADD COLUMN public_id text NOT NULL DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
--> statement-breakpoint
ALTER TABLE displays ADD COLUMN is_public boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE displays ADD CONSTRAINT displays_public_id_key UNIQUE (public_id);
--> statement-breakpoint
ALTER TABLE displays ADD CONSTRAINT displays_public_id_check CHECK (public_id ~ '^[0-9a-f]{16}$');
--> statement-breakpoint
CREATE FUNCTION displays_public_id_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.public_id IS DISTINCT FROM OLD.public_id THEN
    RAISE EXCEPTION 'A display public ID cannot be changed.';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER displays_public_id_immutable BEFORE UPDATE ON displays
FOR EACH ROW EXECUTE FUNCTION displays_public_id_immutable();

--> statement-breakpoint

-- Baseline segment: 20261206060000_public_displays
CREATE FUNCTION get_public_display(p_public_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT jsonb_build_object(
    'name', d.name,
    'showStatus', d.show_status,
    'showComments', d.show_comments,
    'showDescription', d.show_description,
    'showLastUpdated', d.show_last_updated,
    'showDifficulty', d.show_difficulty,
    'showDogsAllowed', d.show_dogs_allowed,
    'showBikesAllowed', d.show_bikes_allowed,
    'trails', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'trailEn', tn.en,
        'trailFr', tn.fr,
        'difficulty', t.difficulty,
        'dogsAllowed', t.dogs_allowed,
        'bikesAllowed', t.bikes_allowed,
        'effectiveAt', r.effective_at,
        'statusEn', sn.en,
        'statusFr', sn.fr,
        'description', r.description,
        'conditions', coalesce((
          SELECT jsonb_agg(jsonb_build_object('en', cn.en, 'fr', cn.fr)
            ORDER BY lower(coalesce(cn.en, cn.fr)), c.id)
          FROM trail_condition_update_tags rc
          JOIN trail_condition_tags c ON c.tenant_id = rc.tenant_id AND c.id = rc.condition_tag_id
          JOIN multilingual_texts cn ON cn.tenant_id = c.tenant_id AND cn.id = c.name_id
          WHERE rc.tenant_id = r.tenant_id AND rc.condition_update_id = r.id
        ), '[]'::jsonb)
      ) ORDER BY dt.position)
      FROM display_trails dt
      JOIN trails t ON t.tenant_id = dt.tenant_id AND t.id = dt.trail_id
      JOIN multilingual_texts tn ON tn.tenant_id = t.tenant_id AND tn.id = t.name_id
      LEFT JOIN LATERAL (
        SELECT latest.* FROM trail_condition_updates latest
        JOIN scheduled_actions action ON action.tenant_id = latest.tenant_id AND action.id = latest.action_id
        WHERE latest.tenant_id = t.tenant_id AND latest.trail_id = t.id
          AND latest.effective_at <= now() AND action.applied_at IS NOT NULL
        ORDER BY latest.effective_at DESC, action.sequence DESC
        LIMIT 1
      ) r ON true
      LEFT JOIN trail_statuses s ON s.tenant_id = r.tenant_id AND s.id = r.status_id
      LEFT JOIN multilingual_texts sn ON sn.tenant_id = s.tenant_id AND sn.id = s.name_id
      WHERE dt.tenant_id = d.tenant_id AND dt.display_id = d.id
        AND t.is_public AND t.archived_at IS NULL
    ), '[]'::jsonb)
  )
  FROM displays d
  WHERE d.public_id = p_public_id;
END;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION get_public_display(text) TO PUBLIC;
--> statement-breakpoint

-- Trail observations and tenant-configurable public access.
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION audit_trail_change() SET search_path = pg_catalog, %I', current_schema());
END $$;
--> statement-breakpoint
CREATE TABLE trail_report_public_permissions (
  id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  "create" boolean NOT NULL DEFAULT true,
  "read" boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE FUNCTION initialize_trail_report_public_permissions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO trail_report_public_permissions (id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('ALTER FUNCTION initialize_trail_report_public_permissions() SET search_path = pg_catalog, %I', current_schema());
END $$;
--> statement-breakpoint
CREATE TRIGGER organizations_initialize_trail_report_public_permissions
AFTER INSERT ON organizations FOR EACH ROW EXECUTE FUNCTION initialize_trail_report_public_permissions();
--> statement-breakpoint
INSERT INTO trail_report_public_permissions (id) SELECT id FROM organizations;
--> statement-breakpoint
ALTER TABLE trail_report_public_permissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY trail_report_public_permissions_select ON trail_report_public_permissions FOR SELECT USING (
  id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(id, 'public_permissions_manage'));
--> statement-breakpoint
CREATE POLICY trail_report_public_permissions_update ON trail_report_public_permissions FOR UPDATE
USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(id, 'public_permissions_manage'))
WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(id, 'public_permissions_manage'));
--> statement-breakpoint
CREATE FUNCTION protect_trail_report_public_permissions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR (NEW."create" AND NOT OLD."create" AND NOT organization_can(OLD.id, 'trail_reports_create'))
    OR (NEW."read" AND NOT OLD."read" AND NOT organization_can(OLD.id, 'trail_reports_read')) THEN
    RAISE EXCEPTION 'Cannot grant public permissions' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trail_report_public_permissions_protect BEFORE UPDATE ON trail_report_public_permissions
FOR EACH ROW EXECUTE FUNCTION protect_trail_report_public_permissions();
--> statement-breakpoint
CREATE TRIGGER trail_report_public_permissions_audit_changes AFTER INSERT OR UPDATE OR DELETE
ON trail_report_public_permissions FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE FUNCTION trail_report_can(p_tenant uuid, p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT coalesce((
    SELECT CASE p_action
      WHEN 'create' THEN p."create" OR organization_can(p_tenant, 'trail_reports_create')
      WHEN 'read' THEN p."read" OR organization_can(p_tenant, 'trail_reports_read')
      ELSE false END
    FROM trail_report_public_permissions p WHERE p.id = p_tenant
  ), false);
END;
--> statement-breakpoint
CREATE FUNCTION trail_report_trail_exists(p_tenant uuid, p_trail uuid, p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT p_tenant = nullif(current_setting('app.tenant_id', true), '')::uuid
    AND trail_report_can(p_tenant, p_action)
    AND EXISTS (SELECT 1 FROM trails WHERE tenant_id = p_tenant AND id = p_trail);
END;
--> statement-breakpoint
CREATE TABLE trail_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trail_id uuid NOT NULL,
  author_id text,
  text text NOT NULL,
  observed_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  unreliable boolean NOT NULL DEFAULT false,
  CONSTRAINT trail_reports_text_check CHECK (char_length(text) <= 10000 AND text ~ '[^[:space:]]'),
  CONSTRAINT trail_reports_trail_fkey FOREIGN KEY (tenant_id, trail_id) REFERENCES trails(tenant_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX trail_reports_trail_observed_idx ON trail_reports(tenant_id, trail_id, observed_at, id);
--> statement-breakpoint
ALTER TABLE trail_reports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY trail_reports_select ON trail_reports FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND trail_report_can(tenant_id, 'read'));
--> statement-breakpoint
CREATE POLICY trail_reports_insert ON trail_reports FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND trail_report_can(tenant_id, 'create')
  AND author_id IS NOT DISTINCT FROM nullif(current_setting('app.user_id', true), '')
  AND observed_at <= clock_timestamp() AND NOT unreliable);
--> statement-breakpoint
CREATE POLICY trail_reports_update ON trail_reports FOR UPDATE
USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_reports_mark_unreliable'))
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'trail_reports_mark_unreliable'));
--> statement-breakpoint
CREATE FUNCTION protect_trail_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND (NEW.observed_at > clock_timestamp() OR NEW.unreliable) THEN
    RAISE EXCEPTION 'Invalid trail report' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'unreliable') IS DISTINCT FROM (to_jsonb(OLD) - 'unreliable') THEN
    RAISE EXCEPTION 'Trail reports are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trail_reports_protect BEFORE INSERT OR UPDATE ON trail_reports
FOR EACH ROW EXECUTE FUNCTION protect_trail_report();
--> statement-breakpoint
CREATE TRIGGER trail_reports_audit_changes AFTER INSERT OR UPDATE OR DELETE ON trail_reports
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE FUNCTION set_trail_report_reliability(p_tenant uuid, p_report uuid, p_unreliable boolean) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  WITH changed AS (
    UPDATE trail_reports SET unreliable = p_unreliable
    WHERE tenant_id = p_tenant AND id = p_report
      AND p_tenant = nullif(current_setting('app.tenant_id', true), '')::uuid
      AND organization_can(p_tenant, 'trail_reports_mark_unreliable')
    RETURNING id
  ) SELECT EXISTS (SELECT 1 FROM changed);
END;

--> statement-breakpoint

-- Baseline segment: 20261206070000_display_names
ALTER TABLE displays ADD COLUMN name_id uuid;
--> statement-breakpoint
DO $$
DECLARE
  d record;
  new_name uuid;
BEGIN
  FOR d IN SELECT id, tenant_id, name FROM displays LOOP
    INSERT INTO multilingual_texts (tenant_id, en, fr) VALUES (d.tenant_id, d.name, d.name) RETURNING id INTO new_name;
    UPDATE displays SET name_id = new_name WHERE id = d.id;
  END LOOP;
END;
$$;
--> statement-breakpoint
ALTER TABLE displays ALTER COLUMN name_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE displays ADD CONSTRAINT displays_name_id_key UNIQUE (name_id);
--> statement-breakpoint
ALTER TABLE displays ADD CONSTRAINT displays_name_fkey FOREIGN KEY (tenant_id, name_id)
  REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE displays DROP CONSTRAINT displays_tenant_id_name_key;
--> statement-breakpoint
ALTER TABLE displays DROP CONSTRAINT displays_name_check;
--> statement-breakpoint
DROP FUNCTION get_public_display(text);
--> statement-breakpoint
ALTER TABLE displays DROP COLUMN name;
--> statement-breakpoint
DROP POLICY multilingual_texts_insert ON multilingual_texts;
--> statement-breakpoint
DROP POLICY multilingual_texts_select ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_select ON multilingual_texts FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND (
    EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = multilingual_texts.tenant_id
      AND t.name_id = multilingual_texts.id AND organization_can(t.tenant_id, 'trails_read'))
    OR EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = multilingual_texts.tenant_id
      AND s.name_id = multilingual_texts.id AND organization_can(s.tenant_id, 'trail_statuses_read'))
    OR EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = multilingual_texts.tenant_id
      AND c.name_id = multilingual_texts.id AND organization_can(c.tenant_id, 'trail_condition_tags_read'))
    OR EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = multilingual_texts.tenant_id
      AND d.name_id = multilingual_texts.id AND organization_can(d.tenant_id, 'displays_read'))
    OR EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = multilingual_texts.tenant_id
      AND r.name_id = multilingual_texts.id)
    OR (
      NOT EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = multilingual_texts.tenant_id AND t.name_id = multilingual_texts.id)
      AND NOT EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = multilingual_texts.tenant_id AND s.name_id = multilingual_texts.id)
      AND NOT EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = multilingual_texts.tenant_id AND c.name_id = multilingual_texts.id)
      AND NOT EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = multilingual_texts.tenant_id AND d.name_id = multilingual_texts.id)
      AND NOT EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = multilingual_texts.tenant_id AND r.name_id = multilingual_texts.id)
      AND (
        organization_can(tenant_id, 'trail_statuses_delete')
        OR organization_can(tenant_id, 'trail_condition_tags_delete')
        OR organization_can(tenant_id, 'displays_delete')
        OR organization_can(tenant_id, 'roles_manage')
      )
    )
  )
);
--> statement-breakpoint
CREATE POLICY multilingual_texts_insert ON multilingual_texts FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND (organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trails_create')
    OR organization_can(tenant_id, 'trail_statuses_create') OR organization_can(tenant_id, 'trail_condition_tags_create')
    OR organization_can(tenant_id, 'displays_create') OR organization_can(tenant_id, 'roles_manage')));
--> statement-breakpoint
DROP POLICY multilingual_texts_update ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_update ON multilingual_texts FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (
    organization_actor_role(tenant_id) = 'owner'
    OR (organization_can(tenant_id, 'trails_update') AND EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = multilingual_texts.tenant_id AND t.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'trail_statuses_update') AND EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = multilingual_texts.tenant_id AND s.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'trail_condition_tags_update') AND EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = multilingual_texts.tenant_id AND c.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'displays_update') AND EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = multilingual_texts.tenant_id AND d.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'roles_manage') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = multilingual_texts.tenant_id AND r.name_id = multilingual_texts.id AND r.name IS NULL))
  )
) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id));
--> statement-breakpoint
DROP POLICY multilingual_texts_delete ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_delete ON multilingual_texts FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (
    organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trail_statuses_delete')
    OR organization_can(tenant_id, 'trail_condition_tags_delete') OR organization_can(tenant_id, 'displays_delete') OR organization_can(tenant_id, 'roles_manage')));
--> statement-breakpoint
CREATE FUNCTION get_public_display(p_public_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT jsonb_build_object(
    'nameEn', dn.en,
    'nameFr', dn.fr,
    'showStatus', d.show_status,
    'showComments', d.show_comments,
    'showDescription', d.show_description,
    'showLastUpdated', d.show_last_updated,
    'showDifficulty', d.show_difficulty,
    'showDogsAllowed', d.show_dogs_allowed,
    'showBikesAllowed', d.show_bikes_allowed,
    'trails', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'trailEn', tn.en,
        'trailFr', tn.fr,
        'difficulty', t.difficulty,
        'dogsAllowed', t.dogs_allowed,
        'bikesAllowed', t.bikes_allowed,
        'effectiveAt', r.effective_at,
        'statusEn', sn.en,
        'statusFr', sn.fr,
        'description', r.description,
        'conditions', coalesce((
          SELECT jsonb_agg(jsonb_build_object('en', cn.en, 'fr', cn.fr)
            ORDER BY lower(coalesce(cn.en, cn.fr)), c.id)
          FROM trail_condition_update_tags rc
          JOIN trail_condition_tags c ON c.tenant_id = rc.tenant_id AND c.id = rc.condition_tag_id
          JOIN multilingual_texts cn ON cn.tenant_id = c.tenant_id AND cn.id = c.name_id
          WHERE rc.tenant_id = r.tenant_id AND rc.condition_update_id = r.id
        ), '[]'::jsonb)
      ) ORDER BY dt.position)
      FROM display_trails dt
      JOIN trails t ON t.tenant_id = dt.tenant_id AND t.id = dt.trail_id
      JOIN multilingual_texts tn ON tn.tenant_id = t.tenant_id AND tn.id = t.name_id
      LEFT JOIN LATERAL (
        SELECT latest.* FROM trail_condition_updates latest
        JOIN scheduled_actions action ON action.tenant_id = latest.tenant_id AND action.id = latest.action_id
        WHERE latest.tenant_id = t.tenant_id AND latest.trail_id = t.id
          AND latest.effective_at <= now() AND action.applied_at IS NOT NULL
        ORDER BY latest.effective_at DESC, action.sequence DESC
        LIMIT 1
      ) r ON true
      LEFT JOIN trail_statuses s ON s.tenant_id = r.tenant_id AND s.id = r.status_id
      LEFT JOIN multilingual_texts sn ON sn.tenant_id = s.tenant_id AND sn.id = s.name_id
      WHERE dt.tenant_id = d.tenant_id AND dt.display_id = d.id
        AND t.is_public AND t.archived_at IS NULL
    ), '[]'::jsonb)
  )
  FROM displays d
  JOIN multilingual_texts dn ON dn.tenant_id = d.tenant_id AND dn.id = d.name_id
  WHERE d.public_id = p_public_id
    AND (d.is_public OR organization_can(d.tenant_id, 'displays_read'));
END;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION get_public_display(text) TO PUBLIC;
