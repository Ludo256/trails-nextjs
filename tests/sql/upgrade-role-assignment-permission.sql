-- Apply to a current-schema database using its schema-owning PostgreSQL role.
-- Review and back up the database before applying; this does not reset data.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'roles'::regclass
    AND attname IN ('roles_manage', 'members_manage') AND NOT attisdropped) THEN
    RAISE EXCEPTION 'This older upgrade cannot be run after the member and role management upgrade';
  END IF;
END;
$$;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS roles_assign boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION normalize_owner_permissions() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.name = 'owner' THEN
    NEW.trails_create := true; NEW.trails_update := true; NEW.trails_delete := true;
    NEW.trail_condition_updates_create := true; NEW.trail_condition_updates_update := true; NEW.trail_condition_updates_delete := true;
    NEW.trail_statuses_create := true; NEW.trail_statuses_update := true; NEW.trail_statuses_delete := true;
    NEW.trail_condition_tags_create := true; NEW.trail_condition_tags_update := true; NEW.trail_condition_tags_delete := true;
    NEW.displays_create := true; NEW.displays_update := true; NEW.displays_delete := true;
    NEW.roles_assign := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS roles_normalize_owner_permissions ON roles;
CREATE TRIGGER roles_normalize_owner_permissions BEFORE INSERT OR UPDATE ON roles
FOR EACH ROW EXECUTE FUNCTION normalize_owner_permissions();
UPDATE roles SET name = 'owner' WHERE name = 'owner';

CREATE OR REPLACE FUNCTION organization_can(p_tenant uuid, p_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT coalesce((
    SELECT CASE WHEN r.name = 'owner' THEN p_permission IN (
      'trails_create', 'trails_update', 'trails_delete',
      'trail_condition_updates_create', 'trail_condition_updates_update', 'trail_condition_updates_delete',
      'trail_statuses_create', 'trail_statuses_update', 'trail_statuses_delete',
      'trail_condition_tags_create', 'trail_condition_tags_update', 'trail_condition_tags_delete',
      'displays_create', 'displays_update', 'displays_delete', 'roles_assign'
    ) ELSE
      CASE p_permission
        WHEN 'trails_create' THEN r.trails_create WHEN 'trails_update' THEN r.trails_update
        WHEN 'trails_delete' THEN r.trails_delete WHEN 'trail_condition_updates_create' THEN r.trail_condition_updates_create
        WHEN 'trail_condition_updates_update' THEN r.trail_condition_updates_update WHEN 'trail_condition_updates_delete' THEN r.trail_condition_updates_delete
        WHEN 'trail_statuses_create' THEN r.trail_statuses_create WHEN 'trail_statuses_update' THEN r.trail_statuses_update
        WHEN 'trail_statuses_delete' THEN r.trail_statuses_delete WHEN 'trail_condition_tags_create' THEN r.trail_condition_tags_create
        WHEN 'trail_condition_tags_update' THEN r.trail_condition_tags_update WHEN 'trail_condition_tags_delete' THEN r.trail_condition_tags_delete
        WHEN 'displays_create' THEN r.displays_create WHEN 'displays_update' THEN r.displays_update
        WHEN 'displays_delete' THEN r.displays_delete WHEN 'roles_assign' THEN r.roles_assign
        ELSE false END END
    FROM organization_memberships m JOIN user_roles ur USING (tenant_id, user_id)
    JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
    WHERE m.tenant_id = p_tenant AND m.user_id = nullif(current_setting('app.user_id', true), '')
  ), false);
END;

DROP POLICY IF EXISTS user_roles_insert ON user_roles;
CREATE POLICY user_roles_insert ON user_roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner'
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = user_roles.tenant_id AND r.id = user_roles.role_id AND r.name IS NULL));
DROP POLICY IF EXISTS user_roles_delete ON user_roles;
CREATE POLICY user_roles_delete ON user_roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner');
DROP POLICY IF EXISTS user_roles_update ON user_roles;
CREATE POLICY user_roles_update ON user_roles FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner'
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'roles_assign')
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner'
  AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = user_roles.tenant_id AND r.id = user_roles.role_id AND r.name IS NULL));

COMMIT;
