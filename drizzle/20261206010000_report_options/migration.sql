CREATE TABLE statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name_id uuid NOT NULL UNIQUE,
  CONSTRAINT statuses_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT statuses_name_fkey FOREIGN KEY (tenant_id, name_id)
    REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX statuses_name_id_idx ON statuses(tenant_id, name_id);
--> statement-breakpoint
CREATE TABLE conditions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name_id uuid NOT NULL UNIQUE,
  CONSTRAINT conditions_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT conditions_name_fkey FOREIGN KEY (tenant_id, name_id)
    REFERENCES multilingual_texts(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX conditions_name_id_idx ON conditions(tenant_id, name_id);
--> statement-breakpoint
CREATE POLICY multilingual_texts_delete ON multilingual_texts FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
ALTER TABLE statuses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conditions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY statuses_select ON statuses FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY statuses_insert ON statuses FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY statuses_update ON statuses FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY statuses_delete ON statuses FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY conditions_select ON conditions FOR SELECT USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_member(tenant_id)
);
--> statement-breakpoint
CREATE POLICY conditions_insert ON conditions FOR INSERT WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY conditions_update ON conditions FOR UPDATE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
) WITH CHECK (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE POLICY conditions_delete ON conditions FOR DELETE USING (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  AND organization_actor_role(tenant_id) IN ('owner', 'admin')
);
--> statement-breakpoint
CREATE TRIGGER statuses_audit_changes AFTER INSERT OR UPDATE OR DELETE ON statuses
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
--> statement-breakpoint
CREATE TRIGGER conditions_audit_changes AFTER INSERT OR UPDATE OR DELETE ON conditions
FOR EACH ROW EXECUTE FUNCTION audit_trail_change();
