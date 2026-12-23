-- `ssk` logos of the letterhead (issue #251, REQ-080, ADR-SSK-0017): the regional logo,
-- printed at the left of every letter, and the logo of an institution other than the
-- dinas, printed at the right of its own letters. The administrators upload the pictures;
-- no logo is written here. Specification: docs/ssk/spec/data-model.yaml.
--
-- What this file makes the DATABASE decide, for every role that can reach the table:
--
--   1. A logo never changes and is never deleted, because an issued letter names it by id
--      and fingerprint. It only ends: replaced, or taken off the letterhead.
--   2. One place holds one logo in force, and a place is the region or the top unit of an
--      institution other than the dinas.
--   3. A request writes the regional logo only when its scope holds a unit of the dinas,
--      and the logo of an institution only when its scope holds that institution
--      (TST-080-3). WHICH permission the request came in with is the API's check, as
--      everywhere in this module.
--   4. The fingerprint is computed from the stored picture, whoever writes it.
--
-- Every SSK user of the tenant reads the logos: they are printed on the letters that the
-- user may read, and they are neither personal nor secret.
--
-- `awcms_worker` gets nothing: no SSK job reads the logos.

-- 1. The logos ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_logos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  -- The institution whose logo it is; null is the regional logo.
  unit_id uuid,
  -- The type and the size are read from the picture by the API.
  media_type text NOT NULL,
  width_px integer NOT NULL,
  height_px integer NOT NULL,
  content bytea NOT NULL,
  content_sha256 text NOT NULL
    GENERATED ALWAYS AS (encode(sha256(content), 'hex')) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  -- No longer in force: replaced or taken off, and by whom.
  retired_at timestamptz,
  retired_by uuid,
  CONSTRAINT awcms_ssk_logos_media_type_check
    CHECK (media_type IN ('image/png', 'image/jpeg')),
  CONSTRAINT awcms_ssk_logos_size_check
    CHECK (width_px BETWEEN 1 AND 4000 AND height_px BETWEEN 1 AND 4000),
  CONSTRAINT awcms_ssk_logos_content_check
    CHECK (octet_length(content) BETWEEN 1 AND 1048576),
  CONSTRAINT awcms_ssk_logos_retired_check
    CHECK ((retired_at IS NULL) = (retired_by IS NULL)),
  CONSTRAINT awcms_ssk_logos_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_logos_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id),
  CONSTRAINT awcms_ssk_logos_retired_by_fkey
    FOREIGN KEY (tenant_id, retired_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- One logo in force per place; the region (`unit_id` null) is one place, not many.
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_logos_in_force_key
  ON awcms_ssk_logos (tenant_id, unit_id) NULLS NOT DISTINCT
  WHERE retired_at IS NULL;
CREATE INDEX IF NOT EXISTS awcms_ssk_logos_unit_idx
  ON awcms_ssk_logos (tenant_id, unit_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_logos_created_by_idx
  ON awcms_ssk_logos (tenant_id, created_by);
CREATE INDEX IF NOT EXISTS awcms_ssk_logos_retired_by_idx
  ON awcms_ssk_logos (tenant_id, retired_by);

-- 2. Row level security ---------------------------------------------------------------------------
ALTER TABLE awcms_ssk_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_logos FORCE ROW LEVEL SECURITY;

CREATE POLICY awcms_ssk_logos_tenant_isolation ON awcms_ssk_logos
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

-- The scope policies are for every role but the export, which has no acting user (as
-- `sql/9027` does for the cost lines); the worker has no grant either.
CREATE POLICY awcms_ssk_logos_scope_read ON awcms_ssk_logos
  AS RESTRICTIVE FOR SELECT TO awcms_app, awcms_worker
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

-- Written in the caller's own name, and in force: that a logo ended is written later, by
-- who ends it. No role holds the permission for every unit, so `ssk.scope_all` opens
-- nothing here.
CREATE POLICY awcms_ssk_logos_scope_insert ON awcms_ssk_logos
  AS RESTRICTIVE FOR INSERT TO awcms_app, awcms_worker
  WITH CHECK (
    created_by = (SELECT awcms_ssk_ctx_actor())
    AND retired_at IS NULL
    AND CASE
      WHEN unit_id IS NULL
        THEN 'dinas' = ANY ((SELECT awcms_ssk_scope_org_levels())::text[])
      ELSE unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    END
  );

-- The place never changes (section 3), so the row that is ended is judged as it was.
CREATE POLICY awcms_ssk_logos_scope_update ON awcms_ssk_logos
  AS RESTRICTIVE FOR UPDATE TO awcms_app, awcms_worker
  USING (
    CASE
      WHEN unit_id IS NULL
        THEN 'dinas' = ANY ((SELECT awcms_ssk_scope_org_levels())::text[])
      ELSE unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    END
  )
  WITH CHECK (retired_by = (SELECT awcms_ssk_ctx_actor()));

-- 3. Guards ---------------------------------------------------------------------------------------
-- Whether a unit is an institution, and of which level, never changes (`sql/9005`).
CREATE OR REPLACE FUNCTION awcms_ssk_guard_logo_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.unit_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM awcms_ssk_units u
       WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.unit_id
         AND u.office_id = u.institution_office_id
         AND u.org_level <> 'dinas'
     ) THEN
    RAISE EXCEPTION 'awcms_ssk: [LOGO_PLACE_INVALID] only an institution other than the dinas has a logo of its own'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_logos_insert_guard
  BEFORE INSERT ON awcms_ssk_logos
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_logo_insert();

-- `content_sha256` is not compared: it is computed from `content` after this runs.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_logo_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.retired_at IS NULL
     AND NEW.retired_at IS NOT NULL
     AND NEW.id = OLD.id
     AND NEW.tenant_id = OLD.tenant_id
     AND NEW.unit_id IS NOT DISTINCT FROM OLD.unit_id
     AND NEW.media_type = OLD.media_type
     AND NEW.width_px = OLD.width_px
     AND NEW.height_px = OLD.height_px
     AND NEW.content = OLD.content
     AND NEW.created_at = OLD.created_at
     AND NEW.created_by = OLD.created_by THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'awcms_ssk: [LOGO_IMMUTABLE] a logo only ends, once; it is never changed or deleted'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_logos_change_guard
  BEFORE UPDATE OR DELETE ON awcms_ssk_logos
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_logo_change();

-- 4. Privileges -----------------------------------------------------------------------------------
REVOKE ALL ON awcms_ssk_logos FROM PUBLIC;
REVOKE ALL ON awcms_ssk_logos FROM awcms_worker;
REVOKE ALL ON awcms_ssk_logos FROM awcms_app;

GRANT SELECT, INSERT, UPDATE ON awcms_ssk_logos TO awcms_app;

-- The exit export carries every logo, also the ended ones, because issued letters name
-- them (`domain/exit-tables.ts`).
GRANT SELECT (id, tenant_id, unit_id, media_type, width_px, height_px, content_sha256, created_at, created_by, retired_at, retired_by, content)
  ON awcms_ssk_logos TO awcms_ssk_export;
