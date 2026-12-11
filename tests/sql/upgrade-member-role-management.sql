-- Apply after upgrade-role-assignment-permission.sql, using the schema owner.
-- Review and back up the database before applying.
BEGIN;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS roles_manage boolean NOT NULL DEFAULT false;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS members_manage boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION normalize_owner_permissions() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.name = 'owner' THEN
    NEW.trails_create := true; NEW.trails_update := true; NEW.trails_delete := true;
    NEW.trail_condition_updates_create := true; NEW.trail_condition_updates_update := true; NEW.trail_condition_updates_delete := true;
    NEW.trail_statuses_create := true; NEW.trail_statuses_update := true; NEW.trail_statuses_delete := true;
    NEW.trail_condition_tags_create := true; NEW.trail_condition_tags_update := true; NEW.trail_condition_tags_delete := true;
    NEW.displays_create := true; NEW.displays_update := true; NEW.displays_delete := true;
    NEW.roles_assign := true; NEW.roles_manage := true; NEW.members_manage := true;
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
      'displays_create', 'displays_update', 'displays_delete',
      'roles_assign', 'roles_manage', 'members_manage'
    ) ELSE CASE p_permission
      WHEN 'trails_create' THEN r.trails_create WHEN 'trails_update' THEN r.trails_update WHEN 'trails_delete' THEN r.trails_delete
      WHEN 'trail_condition_updates_create' THEN r.trail_condition_updates_create WHEN 'trail_condition_updates_update' THEN r.trail_condition_updates_update WHEN 'trail_condition_updates_delete' THEN r.trail_condition_updates_delete
      WHEN 'trail_statuses_create' THEN r.trail_statuses_create WHEN 'trail_statuses_update' THEN r.trail_statuses_update WHEN 'trail_statuses_delete' THEN r.trail_statuses_delete
      WHEN 'trail_condition_tags_create' THEN r.trail_condition_tags_create WHEN 'trail_condition_tags_update' THEN r.trail_condition_tags_update WHEN 'trail_condition_tags_delete' THEN r.trail_condition_tags_delete
      WHEN 'displays_create' THEN r.displays_create WHEN 'displays_update' THEN r.displays_update WHEN 'displays_delete' THEN r.displays_delete
      WHEN 'roles_assign' THEN r.roles_assign WHEN 'roles_manage' THEN r.roles_manage WHEN 'members_manage' THEN r.members_manage
      ELSE false END END
    FROM organization_memberships m JOIN user_roles ur USING (tenant_id, user_id)
    JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
    WHERE m.tenant_id = p_tenant AND m.user_id = nullif(current_setting('app.user_id', true), '')
  ), false);
END;

DROP POLICY IF EXISTS memberships_delete ON organization_memberships;
CREATE POLICY memberships_delete ON organization_memberships FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_can(tenant_id, 'members_manage')
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner');

DROP POLICY IF EXISTS roles_insert ON roles;
CREATE POLICY roles_insert ON roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL);
DROP POLICY IF EXISTS roles_update ON roles;
CREATE POLICY roles_update ON roles FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL);
DROP POLICY IF EXISTS roles_delete ON roles;
CREATE POLICY roles_delete ON roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage') AND name IS NULL);

DROP POLICY IF EXISTS invitations_insert ON invitations;
CREATE POLICY invitations_insert ON invitations FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND invited_by = nullif(current_setting('app.user_id', true), '')
  AND organization_can(tenant_id, 'members_manage')
  AND (role_id IS NULL OR (organization_can(tenant_id, 'roles_assign') AND EXISTS (
    SELECT 1 FROM roles r WHERE r.tenant_id = invitations.tenant_id AND r.id = invitations.role_id AND r.name IS NULL))));
DROP POLICY IF EXISTS invitations_select ON invitations;
CREATE POLICY invitations_select ON invitations FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND (organization_can(tenant_id, 'members_manage') OR organization_can(tenant_id, 'roles_manage')));
DROP POLICY IF EXISTS invitations_delete ON invitations;
CREATE POLICY invitations_delete ON invitations FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'roles_manage')
  AND (accepted_at IS NOT NULL OR expires_at <= now()));

DROP POLICY IF EXISTS multilingual_texts_insert ON multilingual_texts;
CREATE POLICY multilingual_texts_insert ON multilingual_texts FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
  AND (organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trails_create')
    OR organization_can(tenant_id, 'trail_statuses_create') OR organization_can(tenant_id, 'trail_condition_tags_create')
    OR organization_can(tenant_id, 'displays_create') OR organization_can(tenant_id, 'roles_manage')));
DROP POLICY IF EXISTS multilingual_texts_update ON multilingual_texts;
CREATE POLICY multilingual_texts_update ON multilingual_texts FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
  AND (organization_actor_role(tenant_id) = 'owner'
    OR (organization_can(tenant_id, 'trails_update') AND EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = multilingual_texts.tenant_id AND t.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'trail_statuses_update') AND EXISTS (SELECT 1 FROM trail_statuses s WHERE s.tenant_id = multilingual_texts.tenant_id AND s.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'trail_condition_tags_update') AND EXISTS (SELECT 1 FROM trail_condition_tags c WHERE c.tenant_id = multilingual_texts.tenant_id AND c.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'displays_update') AND EXISTS (SELECT 1 FROM displays d WHERE d.tenant_id = multilingual_texts.tenant_id AND d.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'roles_manage') AND EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = multilingual_texts.tenant_id AND r.name_id = multilingual_texts.id AND r.name IS NULL))
  )) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id));
DROP POLICY IF EXISTS multilingual_texts_delete ON multilingual_texts;
CREATE POLICY multilingual_texts_delete ON multilingual_texts FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id) AND (
    organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trail_statuses_delete')
    OR organization_can(tenant_id, 'trail_condition_tags_delete') OR organization_can(tenant_id, 'displays_delete')
    OR organization_can(tenant_id, 'roles_manage')));
COMMIT;
