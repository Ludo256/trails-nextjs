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
