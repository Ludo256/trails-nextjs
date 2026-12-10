-- Run as the schema owner with the application schema on the search path.
BEGIN;

ALTER TABLE invitations ADD COLUMN IF NOT EXISTS created_at timestamp with time zone;
ALTER TABLE invitations ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS revoked_at timestamp with time zone;

CREATE OR REPLACE FUNCTION revoke_organization_invitation(p_tenant uuid, p_invitation uuid) RETURNS boolean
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

CREATE OR REPLACE FUNCTION inspect_organization_invitation(p_hash text)
RETURNS TABLE(organization_name text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT o.name, CASE WHEN i.accepted_at IS NOT NULL THEN 'accepted'
    WHEN i.revoked_at IS NOT NULL THEN 'revoked'
    WHEN i.expires_at <= now() THEN 'expired' ELSE 'pending' END
  FROM invitations i JOIN organizations o ON o.id = i.tenant_id
  WHERE i.token_hash = p_hash;
END;

CREATE OR REPLACE FUNCTION decline_organization_invitation(p_hash text) RETURNS boolean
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

COMMIT;
