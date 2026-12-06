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
