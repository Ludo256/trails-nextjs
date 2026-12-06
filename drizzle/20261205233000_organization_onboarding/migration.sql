CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by text NOT NULL REFERENCES "user"(id),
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
    WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.expires_at > now()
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
