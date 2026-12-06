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
