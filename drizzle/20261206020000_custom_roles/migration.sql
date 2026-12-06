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
  ADD COLUMN reports_create boolean NOT NULL DEFAULT false,
  ADD COLUMN reports_update boolean NOT NULL DEFAULT false,
  ADD COLUMN reports_delete boolean NOT NULL DEFAULT false,
  ADD COLUMN statuses_create boolean NOT NULL DEFAULT false,
  ADD COLUMN statuses_update boolean NOT NULL DEFAULT false,
  ADD COLUMN statuses_delete boolean NOT NULL DEFAULT false,
  ADD COLUMN comments_create boolean NOT NULL DEFAULT false,
  ADD COLUMN comments_update boolean NOT NULL DEFAULT false,
  ADD COLUMN comments_delete boolean NOT NULL DEFAULT false,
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
      'reports_create', 'reports_update', 'reports_delete',
      'statuses_create', 'statuses_update', 'statuses_delete',
      'comments_create', 'comments_update', 'comments_delete'
    ) ELSE
      CASE p_permission
        WHEN 'trails_create' THEN r.trails_create WHEN 'trails_update' THEN r.trails_update
        WHEN 'trails_delete' THEN r.trails_delete WHEN 'reports_create' THEN r.reports_create
        WHEN 'reports_update' THEN r.reports_update WHEN 'reports_delete' THEN r.reports_delete
        WHEN 'statuses_create' THEN r.statuses_create WHEN 'statuses_update' THEN r.statuses_update
        WHEN 'statuses_delete' THEN r.statuses_delete WHEN 'comments_create' THEN r.comments_create
        WHEN 'comments_update' THEN r.comments_update WHEN 'comments_delete' THEN r.comments_delete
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
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner'
  AND organization_user_role(tenant_id, user_id) IS DISTINCT FROM 'owner');
--> statement-breakpoint
CREATE POLICY roles_insert ON roles FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner' AND name IS NULL);
--> statement-breakpoint
CREATE POLICY roles_update ON roles FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner' AND name IS NULL
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner' AND name IS NULL);
--> statement-breakpoint
CREATE POLICY roles_delete ON roles FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner' AND name IS NULL);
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
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner'
  AND invited_by = nullif(current_setting('app.user_id', true), '')
  AND (role_id IS NULL OR EXISTS (SELECT 1 FROM roles r WHERE r.tenant_id = invitations.tenant_id AND r.id = invitations.role_id AND r.name IS NULL)));
--> statement-breakpoint
CREATE POLICY invitations_select ON invitations FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner');
--> statement-breakpoint
CREATE POLICY invitations_delete ON invitations FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_actor_role(tenant_id) = 'owner'
  AND (accepted_at IS NOT NULL OR expires_at <= now()));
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
DROP POLICY statuses_insert ON statuses;
--> statement-breakpoint
CREATE POLICY statuses_insert ON statuses FOR INSERT WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'statuses_create'));
--> statement-breakpoint
DROP POLICY statuses_update ON statuses;
--> statement-breakpoint
CREATE POLICY statuses_update ON statuses FOR UPDATE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'statuses_update'))
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'statuses_update'));
--> statement-breakpoint
DROP POLICY statuses_delete ON statuses;
--> statement-breakpoint
CREATE POLICY statuses_delete ON statuses FOR DELETE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'statuses_delete'));
--> statement-breakpoint
DROP POLICY conditions_insert ON conditions;
--> statement-breakpoint
CREATE POLICY conditions_insert ON conditions FOR INSERT WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'comments_create'));
--> statement-breakpoint
DROP POLICY conditions_update ON conditions;
--> statement-breakpoint
CREATE POLICY conditions_update ON conditions FOR UPDATE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'comments_update'))
WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'comments_update'));
--> statement-breakpoint
DROP POLICY conditions_delete ON conditions;
--> statement-breakpoint
CREATE POLICY conditions_delete ON conditions FOR DELETE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_can(tenant_id, 'comments_delete'));
--> statement-breakpoint
DROP POLICY multilingual_texts_insert ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_insert ON multilingual_texts FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND (organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'trails_create')
    OR organization_can(tenant_id, 'statuses_create') OR organization_can(tenant_id, 'comments_create')));
--> statement-breakpoint
DROP POLICY multilingual_texts_update ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_update ON multilingual_texts FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (
    organization_actor_role(tenant_id) = 'owner'
    OR (organization_can(tenant_id, 'trails_update') AND EXISTS (SELECT 1 FROM trails t WHERE t.tenant_id = multilingual_texts.tenant_id AND t.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'statuses_update') AND EXISTS (SELECT 1 FROM statuses s WHERE s.tenant_id = multilingual_texts.tenant_id AND s.name_id = multilingual_texts.id))
    OR (organization_can(tenant_id, 'comments_update') AND EXISTS (SELECT 1 FROM conditions c WHERE c.tenant_id = multilingual_texts.tenant_id AND c.name_id = multilingual_texts.id))
  )
) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id));
--> statement-breakpoint
DROP POLICY IF EXISTS multilingual_texts_delete ON multilingual_texts;
--> statement-breakpoint
CREATE POLICY multilingual_texts_delete ON multilingual_texts FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (
    organization_actor_role(tenant_id) = 'owner' OR organization_can(tenant_id, 'statuses_delete') OR organization_can(tenant_id, 'comments_delete')));
