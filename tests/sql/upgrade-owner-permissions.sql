-- Apply once to an existing database using its schema-owning PostgreSQL role.
-- Review and back up the database before applying; this does not reset data.
BEGIN;

CREATE OR REPLACE FUNCTION normalize_owner_permissions() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.name = 'owner' THEN
    NEW.trails_create := true; NEW.trails_update := true; NEW.trails_delete := true;
    NEW.trail_condition_updates_create := true; NEW.trail_condition_updates_update := true; NEW.trail_condition_updates_delete := true;
    IF to_jsonb(NEW) ?& ARRAY['trail_statuses_create', 'trail_statuses_update', 'trail_statuses_delete',
      'trail_condition_tags_create', 'trail_condition_tags_update', 'trail_condition_tags_delete'] THEN
      NEW.trail_statuses_create := true; NEW.trail_statuses_update := true; NEW.trail_statuses_delete := true;
      NEW.trail_condition_tags_create := true; NEW.trail_condition_tags_update := true; NEW.trail_condition_tags_delete := true;
    ELSIF to_jsonb(NEW) ?& ARRAY['statuses_create', 'statuses_update', 'statuses_delete',
      'comments_create', 'comments_update', 'comments_delete'] THEN
      NEW.statuses_create := true; NEW.statuses_update := true; NEW.statuses_delete := true;
      NEW.comments_create := true; NEW.comments_update := true; NEW.comments_delete := true;
    ELSE
      RAISE EXCEPTION 'Unsupported owner permission schema';
    END IF;
    NEW.displays_create := true; NEW.displays_update := true; NEW.displays_delete := true;
    IF to_jsonb(NEW) ? 'roles_assign' THEN
      NEW.roles_assign := true;
    END IF;
    IF to_jsonb(NEW) ? 'roles_manage' THEN
      NEW.roles_manage := true; NEW.members_manage := true;
    END IF;
    IF to_jsonb(NEW) ? 'trail_reports_create' THEN
      NEW.trail_reports_create := true; NEW.trail_reports_read := true;
      NEW.trail_reports_mark_unreliable := true; NEW.public_permissions_manage := true;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS roles_normalize_owner_permissions ON roles;
CREATE TRIGGER roles_normalize_owner_permissions BEFORE INSERT OR UPDATE ON roles
FOR EACH ROW EXECUTE FUNCTION normalize_owner_permissions();

UPDATE roles SET name = 'owner' WHERE name = 'owner';

COMMIT;
