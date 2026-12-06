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
