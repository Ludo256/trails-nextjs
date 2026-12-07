CREATE TABLE scheduled_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence bigint GENERATED ALWAYS AS IDENTITY NOT NULL UNIQUE,
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trail_id uuid NOT NULL,
  status_id uuid,
  reset_conditions boolean NOT NULL DEFAULT false,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  description text,
  effective_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  applied_at timestamp with time zone,
  CONSTRAINT scheduled_actions_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT scheduled_actions_tenant_id_id_trail_id_key UNIQUE (tenant_id, id, trail_id),
  CONSTRAINT scheduled_actions_trail_fkey FOREIGN KEY (tenant_id, trail_id)
    REFERENCES trails(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT scheduled_actions_status_fkey FOREIGN KEY (tenant_id, status_id)
    REFERENCES statuses(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX scheduled_actions_due_idx ON scheduled_actions(tenant_id, applied_at, effective_at);
--> statement-breakpoint
CREATE INDEX scheduled_actions_trail_order_idx ON scheduled_actions(tenant_id, trail_id, effective_at, sequence);
--> statement-breakpoint
CREATE INDEX scheduled_actions_status_id_idx ON scheduled_actions(tenant_id, status_id);
--> statement-breakpoint
CREATE INDEX scheduled_actions_author_id_idx ON scheduled_actions(tenant_id, author_id);
--> statement-breakpoint
CREATE TABLE scheduled_action_conditions (
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  action_id uuid NOT NULL,
  condition_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('add', 'remove')),
  PRIMARY KEY (tenant_id, action_id, condition_id),
  CONSTRAINT scheduled_action_conditions_action_fkey FOREIGN KEY (tenant_id, action_id)
    REFERENCES scheduled_actions(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT scheduled_action_conditions_condition_fkey FOREIGN KEY (tenant_id, condition_id)
    REFERENCES conditions(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX scheduled_action_conditions_condition_id_idx ON scheduled_action_conditions(tenant_id, condition_id);
--> statement-breakpoint
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trail_id uuid NOT NULL,
  action_id uuid NOT NULL UNIQUE,
  status_id uuid NOT NULL,
  author_id text REFERENCES "user"(id) ON DELETE SET NULL,
  effective_at timestamp with time zone NOT NULL,
  description text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT reports_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT reports_trail_fkey FOREIGN KEY (tenant_id, trail_id)
    REFERENCES trails(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT reports_action_fkey FOREIGN KEY (tenant_id, action_id, trail_id)
    REFERENCES scheduled_actions(tenant_id, id, trail_id) ON DELETE CASCADE,
  CONSTRAINT reports_status_fkey FOREIGN KEY (tenant_id, status_id)
    REFERENCES statuses(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX reports_trail_effective_at_idx ON reports(tenant_id, trail_id, effective_at);
--> statement-breakpoint
CREATE INDEX reports_status_id_idx ON reports(tenant_id, status_id);
--> statement-breakpoint
CREATE INDEX reports_author_id_idx ON reports(tenant_id, author_id);
--> statement-breakpoint
CREATE TABLE report_conditions (
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  report_id uuid NOT NULL,
  condition_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, report_id, condition_id),
  CONSTRAINT report_conditions_report_fkey FOREIGN KEY (tenant_id, report_id)
    REFERENCES reports(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT report_conditions_condition_fkey FOREIGN KEY (tenant_id, condition_id)
    REFERENCES conditions(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX report_conditions_condition_id_idx ON report_conditions(tenant_id, condition_id);
--> statement-breakpoint
ALTER TABLE scheduled_actions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE scheduled_action_conditions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE report_conditions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY scheduled_actions_select ON scheduled_actions FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY scheduled_actions_insert ON scheduled_actions FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_create')
  AND author_id = nullif(current_setting('app.user_id', true), '')
  AND applied_at IS NOT NULL AND effective_at <= applied_at AND applied_at <= clock_timestamp()
  AND status_id IS NOT NULL
);
--> statement-breakpoint
CREATE POLICY scheduled_actions_update ON scheduled_actions FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_update')
  AND applied_at IS NULL AND effective_at > now()
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_update')
  AND applied_at IS NULL AND effective_at > now()
);
--> statement-breakpoint
CREATE POLICY scheduled_actions_delete ON scheduled_actions FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_delete')
  AND applied_at IS NULL AND effective_at > now()
);
--> statement-breakpoint
CREATE POLICY scheduled_action_conditions_select ON scheduled_action_conditions FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY scheduled_action_conditions_insert ON scheduled_action_conditions FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
  AND (
    (organization_can(tenant_id, 'reports_create') AND
      EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = scheduled_action_conditions.tenant_id
        AND a.id = scheduled_action_conditions.action_id
        AND a.author_id = nullif(current_setting('app.user_id', true), '')
        AND a.created_at = transaction_timestamp()))
    OR (organization_can(tenant_id, 'reports_update') AND
      EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = scheduled_action_conditions.tenant_id
        AND a.id = scheduled_action_conditions.action_id AND a.applied_at IS NULL AND a.effective_at > now()))
  )
);
--> statement-breakpoint
CREATE POLICY scheduled_action_conditions_delete ON scheduled_action_conditions FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_update')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = scheduled_action_conditions.tenant_id
    AND a.id = scheduled_action_conditions.action_id AND a.applied_at IS NULL AND a.effective_at > now())
);
--> statement-breakpoint
CREATE POLICY reports_select ON reports FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY reports_insert ON reports FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_create')
  AND author_id = nullif(current_setting('app.user_id', true), '')
  AND effective_at <= clock_timestamp()
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = reports.tenant_id
    AND a.id = reports.action_id AND a.applied_at IS NOT NULL AND a.effective_at = reports.effective_at)
);
--> statement-breakpoint
CREATE POLICY reports_update ON reports FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_update')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = reports.tenant_id
    AND a.id = reports.action_id AND a.applied_at IS NULL AND a.effective_at > now())
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_update')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = reports.tenant_id
    AND a.id = reports.action_id AND a.applied_at IS NULL AND a.effective_at > now())
);
--> statement-breakpoint
CREATE POLICY reports_delete ON reports FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_delete')
  AND EXISTS (SELECT 1 FROM scheduled_actions a WHERE a.tenant_id = reports.tenant_id
    AND a.id = reports.action_id AND a.applied_at IS NULL AND a.effective_at > now())
);
--> statement-breakpoint
CREATE POLICY report_conditions_select ON report_conditions FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY report_conditions_insert ON report_conditions FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
  AND (
    (organization_can(tenant_id, 'reports_create') AND
      EXISTS (
        SELECT 1 FROM reports r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
        WHERE r.tenant_id = report_conditions.tenant_id AND r.id = report_conditions.report_id
          AND r.author_id = nullif(current_setting('app.user_id', true), '')
          AND r.created_at = transaction_timestamp() AND a.created_at = transaction_timestamp()
      ))
    OR (organization_can(tenant_id, 'reports_update') AND
      EXISTS (
        SELECT 1 FROM reports r JOIN scheduled_actions a
          ON a.tenant_id = r.tenant_id AND a.id = r.action_id
        WHERE r.tenant_id = report_conditions.tenant_id AND r.id = report_conditions.report_id
          AND a.applied_at IS NULL AND a.effective_at > now()
      ))
  )
);
--> statement-breakpoint
CREATE POLICY report_conditions_delete ON report_conditions FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id) AND organization_can(tenant_id, 'reports_update')
  AND EXISTS (
    SELECT 1 FROM reports r JOIN scheduled_actions a ON a.tenant_id = r.tenant_id AND a.id = r.action_id
    WHERE r.tenant_id = report_conditions.tenant_id AND r.id = report_conditions.report_id
      AND a.applied_at IS NULL AND a.effective_at > now()
  )
);
--> statement-breakpoint
CREATE TRIGGER scheduled_actions_audit_changes AFTER INSERT OR UPDATE OR DELETE ON scheduled_actions
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE TRIGGER reports_audit_changes AFTER INSERT OR UPDATE OR DELETE ON reports
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE FUNCTION audit_report_condition_change() RETURNS trigger LANGUAGE plpgsql AS $$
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
    subject_id := concat_ws(':',
      coalesce(new_data ->> 'tenant_id', old_data ->> 'tenant_id'),
      coalesce(new_data ->> 'report_id', new_data ->> 'action_id',
        old_data ->> 'report_id', old_data ->> 'action_id'),
      coalesce(new_data ->> 'condition_id', old_data ->> 'condition_id'));
    INSERT INTO data_audit_events(actor_id, entity_type, entity_id, operation, changes)
    VALUES (nullif(current_setting('app.user_id', true), ''), TG_TABLE_NAME, subject_id,
      CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'update' ELSE 'delete' END, diff);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER report_conditions_audit_changes AFTER INSERT OR UPDATE OR DELETE ON report_conditions
FOR EACH ROW EXECUTE FUNCTION audit_report_condition_change();
--> statement-breakpoint
CREATE TRIGGER scheduled_action_conditions_audit_changes AFTER INSERT OR UPDATE OR DELETE ON scheduled_action_conditions
FOR EACH ROW EXECUTE FUNCTION audit_report_condition_change();
--> statement-breakpoint
CREATE FUNCTION get_public_trail_report(p_trail_id uuid)
RETURNS TABLE (
  "trailId" uuid,
  "trailEn" text,
  "trailFr" text,
  "effectiveAt" timestamp with time zone,
  "statusEn" text,
  "statusFr" text,
  conditions jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
BEGIN ATOMIC
  SELECT t.id, tn.en, tn.fr, r.effective_at, sn.en, sn.fr,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('en', cn.en, 'fr', cn.fr)
        ORDER BY lower(coalesce(cn.en, cn.fr)), c.id)
      FROM report_conditions rc
      JOIN conditions c ON c.tenant_id = rc.tenant_id AND c.id = rc.condition_id
      JOIN multilingual_texts cn ON cn.tenant_id = c.tenant_id AND cn.id = c.name_id
      WHERE rc.tenant_id = r.tenant_id AND rc.report_id = r.id
    ), '[]'::jsonb)
  FROM trails t
  JOIN multilingual_texts tn ON tn.tenant_id = t.tenant_id AND tn.id = t.name_id
  LEFT JOIN LATERAL (
    SELECT latest.* FROM reports latest
    JOIN scheduled_actions action ON action.tenant_id = latest.tenant_id AND action.id = latest.action_id
    WHERE latest.tenant_id = t.tenant_id AND latest.trail_id = t.id
      AND latest.effective_at <= now() AND action.applied_at IS NOT NULL
    ORDER BY latest.effective_at DESC, action.sequence DESC
    LIMIT 1
  ) r ON true
  LEFT JOIN statuses s ON s.tenant_id = r.tenant_id AND s.id = r.status_id
  LEFT JOIN multilingual_texts sn ON sn.tenant_id = s.tenant_id AND sn.id = s.name_id
  WHERE t.id = p_trail_id AND t.is_public AND t.archived_at IS NULL;
END;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION get_public_trail_report(uuid) TO PUBLIC;
