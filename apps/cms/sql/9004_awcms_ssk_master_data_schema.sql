-- `ssk` master data schema (issue S1/03, ADR-SSK-0002): what units, office
-- holders and unit work areas need on top of `sql/9001`.
--
-- Source of truth for columns and rules: `docs/ssk/spec/data-model.yaml`. Row
-- level security policies and the guard triggers are in `sql/9005`; this file
-- creates the columns, the constraints and the table, turns RLS on, and sets the
-- privileges. `sql/9001` to `sql/9003` are applied migrations and are not edited.
--
-- ## What changes
--
-- 1. `awcms_ssk_units` gains the two optimistic-lock counters of the contract
--    (`rowVersion` of a unit, `rowVersion` of its work area set).
-- 2. `awcms_ssk_office_holders` gains the rule `sql/9001` deferred to this slice
--    (REQ-031): no two DEFINITIVE holders of one office in one unit at the same
--    time, as an exclusion constraint. A term is the half-open interval
--    `[effective_from, end)` where `end` is the earlier of `effective_to` and
--    `revoked_at`, so `effective_to` is EXCLUSIVE and a revoked term stops
--    blocking from the moment it was revoked. Plt and Plh are not constrained
--    against each other: the spec names only the definitive holder.
-- 3. `awcms_ssk_unit_service_areas` (REQ-039): the villages a puskesmas, pustu or
--    poskesdes serves. One row per unit and village.
--
-- ## Values that wait for the owner
--
-- Nothing here locks one. The unit kinds and their parents are data
-- (`sql/9005` function `awcms_ssk_unit_kind_rules`, from the spec file), the
-- letter code keeps only its length bound, and no retention is set (OD-09).
--
-- ## Privileges
--
-- `awcms_app` keeps no DELETE on units and office holders (a record ends by
-- status or revocation). The work area table is the one exception: a puskesmas's
-- villages are a set that is REPLACED, not a record that is kept, so the
-- application role may DELETE a row of it and may not UPDATE it. `awcms_worker`
-- gets nothing: no SSK job exists.

-- `btree_gist` lets uuid and text equality take part in a GiST exclusion
-- constraint. It is a trusted extension and `sql/180` (booking) already creates it;
-- IF NOT EXISTS makes the order of the two files irrelevant.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Units ---------------------------------------------------------------------
ALTER TABLE awcms_ssk_units
  ADD COLUMN row_version integer NOT NULL DEFAULT 1,
  ADD COLUMN service_area_version integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT awcms_ssk_units_row_version_check
    CHECK (row_version >= 1),
  ADD CONSTRAINT awcms_ssk_units_service_area_version_check
    CHECK (service_area_version >= 1);

-- 2. Office holders: no overlapping definitive terms ---------------------------
-- The end of a term is the earlier of `effective_to` and `revoked_at`
-- (LEAST ignores NULL), or infinity. GREATEST keeps the range valid when a term is
-- revoked before it starts: such a term is empty and overlaps nothing.
ALTER TABLE awcms_ssk_office_holders
  ADD CONSTRAINT awcms_ssk_office_holders_definitive_overlap_excl
  EXCLUDE USING gist (
    tenant_id WITH =,
    unit_id WITH =,
    role_key WITH =,
    tstzrange(
      effective_from,
      greatest(
        effective_from,
        coalesce(least(effective_to, revoked_at), 'infinity'::timestamptz)
      ),
      '[)'
    ) WITH &&
  ) WHERE (capacity = 'definitive');

-- 3. Unit work areas -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_unit_service_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  unit_id uuid NOT NULL,
  -- A copy of the unit's kind, kept equal by the guard trigger, so that the
  -- partial unique index below can single out puskesmas.
  unit_kind text NOT NULL,
  village_code text NOT NULL,
  -- The version of the region dataset the code was validated against.
  region_dataset_id uuid NOT NULL REFERENCES awcms_idn_region_datasets (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_unit_service_areas_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_unit_service_areas_unit_village_key
    UNIQUE (tenant_id, unit_id, village_code),
  CONSTRAINT awcms_ssk_unit_service_areas_village_check
    CHECK (village_code ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[0-9]{4}$'),
  CONSTRAINT awcms_ssk_unit_service_areas_kind_check
    CHECK (char_length(unit_kind) BETWEEN 1 AND 60),
  CONSTRAINT awcms_ssk_unit_service_areas_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_unit_service_areas_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- A village belongs to one puskesmas only (ALG-007 step 4, `AREA_TAKEN`).
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_unit_service_areas_puskesmas_village_key
  ON awcms_ssk_unit_service_areas (tenant_id, village_code)
  WHERE unit_kind = 'puskesmas';
CREATE INDEX IF NOT EXISTS awcms_ssk_unit_service_areas_village_idx
  ON awcms_ssk_unit_service_areas (tenant_id, village_code);
CREATE INDEX IF NOT EXISTS awcms_ssk_unit_service_areas_created_by_idx
  ON awcms_ssk_unit_service_areas (tenant_id, created_by);
CREATE INDEX IF NOT EXISTS awcms_ssk_unit_service_areas_dataset_idx
  ON awcms_ssk_unit_service_areas (region_dataset_id);

-- 4. RLS on, always: ENABLE and FORCE, before any policy exists ------------------
ALTER TABLE awcms_ssk_unit_service_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_unit_service_areas FORCE ROW LEVEL SECURITY;

-- 5. Privileges --------------------------------------------------------------------
-- A set that is replaced: INSERT and DELETE, never UPDATE; no TRUNCATE.
REVOKE UPDATE, TRUNCATE ON awcms_ssk_unit_service_areas FROM awcms_app;
REVOKE ALL ON awcms_ssk_unit_service_areas FROM awcms_worker;
