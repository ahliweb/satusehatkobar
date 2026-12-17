-- `ssk` duty order draft tables (issue S1/12, ADR-SSK-0002): the staff positions
-- the executors are read through, the ordered destinations of a duty order and the
-- cost lines of its travel order (SPD). Specification: docs/ssk/spec/data-model.yaml;
-- the policies and guards follow in `sql/9013`.
--
-- Three tables, every one with a composite tenant foreign key, `tenant_id` first in
-- its keys, and row level security enabled AND forced before any policy exists.
--
--   * `awcms_ssk_staff_positions`: the rank and the position of a person on a day.
--     The person stays in `hr_workforce` and `profile_identity`; no name and no
--     employee number is copied here. Ranges never overlap per employment (EXCLUDE).
--     No operation of this slice writes the table (a later slice owns the screen and
--     the closing of a row), so the application role gets SELECT only.
--   * `awcms_ssk_duty_order_destinations`: the stops of a trip, replaced as a set
--     while the order is a draft (so INSERT and DELETE, never UPDATE).
--   * `awcms_ssk_duty_order_cost_lines`: the planned cost of the SPD, replaced as a
--     set. `amount` is a GENERATED column: round(quantity x unit price, 2) is
--     computed by the database and a client value can never reach it (REQ-009,
--     ALG-006).
--
-- `awcms_ssk_duty_order_members` gets one more key (`tenant_id, duty_order_id, id`),
-- the target of the composite foreign key that proves a cost line's executor
-- belongs to the same duty order, and DELETE for the application role: the set of
-- executors of a draft is replaced like the stops and the lines are, and a trigger
-- (`sql/9013`) refuses the delete outside a draft. Every other table of the module
-- keeps its "no DELETE" rule.
--
-- `awcms_worker` gets nothing: no SSK job exists.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. The key a cost line uses to prove its executor ---------------------------------
ALTER TABLE awcms_ssk_duty_order_members
  ADD CONSTRAINT awcms_ssk_duty_order_members_with_order_key
  UNIQUE (tenant_id, duty_order_id, id);

-- 2. Staff positions ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_staff_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  employment_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  -- Rank and grade; empty for a person who is not a civil servant.
  rank_grade text,
  position_title text NOT NULL,
  -- A, B or C (Perbup 2/2024 article 7), printed on the SPD.
  travel_class text NOT NULL,
  effective_from date NOT NULL,
  -- Exclusive end; NULL = still in force.
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_staff_positions_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_staff_positions_class_check
    CHECK (travel_class IN ('A', 'B', 'C')),
  CONSTRAINT awcms_ssk_staff_positions_rank_check
    CHECK (rank_grade IS NULL OR char_length(btrim(rank_grade)) BETWEEN 1 AND 80),
  CONSTRAINT awcms_ssk_staff_positions_title_check
    CHECK (char_length(btrim(position_title)) BETWEEN 1 AND 160),
  CONSTRAINT awcms_ssk_staff_positions_range_check
    CHECK (effective_to IS NULL OR effective_to > effective_from),
  -- One position per person on any day.
  CONSTRAINT awcms_ssk_staff_positions_overlap_excl
    EXCLUDE USING gist (
      tenant_id WITH =,
      employment_id WITH =,
      daterange(effective_from, effective_to, '[)') WITH &&
    ),
  CONSTRAINT awcms_ssk_staff_positions_employment_fkey
    FOREIGN KEY (tenant_id, employment_id)
    REFERENCES awcms_hr_employments (tenant_id, id),
  CONSTRAINT awcms_ssk_staff_positions_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_staff_positions_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_staff_positions_unit_idx
  ON awcms_ssk_staff_positions (tenant_id, unit_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_staff_positions_created_by_idx
  ON awcms_ssk_staff_positions (tenant_id, created_by);

-- 3. Destinations ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_duty_order_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  duty_order_id uuid NOT NULL,
  sort_no smallint NOT NULL,
  place_text text NOT NULL,
  region_code text,
  arrive_on date NOT NULL,
  leave_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_duty_order_destinations_tenant_id_key
    UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_destinations_sort_key
    UNIQUE (duty_order_id, sort_no),
  CONSTRAINT awcms_ssk_duty_order_destinations_sort_check
    CHECK (sort_no BETWEEN 1 AND 30),
  CONSTRAINT awcms_ssk_duty_order_destinations_place_check
    CHECK (char_length(btrim(place_text)) BETWEEN 2 AND 200),
  CONSTRAINT awcms_ssk_duty_order_destinations_region_check
    CHECK (region_code IS NULL OR region_code ~ '^[0-9.]{2,20}$'),
  CONSTRAINT awcms_ssk_duty_order_destinations_dates_check
    CHECK (leave_on >= arrive_on),
  CONSTRAINT awcms_ssk_duty_order_destinations_duty_order_fkey
    FOREIGN KEY (tenant_id, duty_order_id)
    REFERENCES awcms_ssk_duty_orders (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_destinations_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_destinations_created_by_idx
  ON awcms_ssk_duty_order_destinations (tenant_id, created_by);

-- 4. Cost lines -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_duty_order_cost_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  duty_order_id uuid NOT NULL,
  -- The order the lines were written in, so the screen shows them back unchanged.
  line_no smallint NOT NULL,
  -- NULL = a cost shared by the whole team.
  member_id uuid,
  component text NOT NULL,
  -- Free text for now: the list of funding sources is the owner's decision (OD-05)
  -- and no value of it is written into the code.
  funding_source text NOT NULL,
  account_code text,
  quantity numeric(8, 2) NOT NULL,
  unit_label text NOT NULL,
  unit_price numeric(14, 2) NOT NULL,
  amount numeric(14, 2) GENERATED ALWAYS AS (round(quantity * unit_price, 2)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_duty_order_cost_lines_tenant_id_key
    UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_line_key
    UNIQUE (duty_order_id, line_no),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_line_check
    CHECK (line_no BETWEEN 1 AND 300),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_component_check
    CHECK (component IN ('daily_allowance', 'transport', 'lodging',
                         'representation', 'other')),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_funding_check
    CHECK (char_length(btrim(funding_source)) BETWEEN 1 AND 80),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_account_check
    CHECK (account_code IS NULL OR char_length(btrim(account_code)) BETWEEN 1 AND 40),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_quantity_check CHECK (quantity > 0),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_unit_label_check
    CHECK (char_length(btrim(unit_label)) BETWEEN 1 AND 40),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_price_check CHECK (unit_price >= 0),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_duty_order_fkey
    FOREIGN KEY (tenant_id, duty_order_id)
    REFERENCES awcms_ssk_duty_orders (tenant_id, id),
  -- With MATCH SIMPLE a NULL member id skips the check (a shared cost); a given one
  -- must be an executor of THIS duty order.
  CONSTRAINT awcms_ssk_duty_order_cost_lines_member_fkey
    FOREIGN KEY (tenant_id, duty_order_id, member_id)
    REFERENCES awcms_ssk_duty_order_members (tenant_id, duty_order_id, id),
  CONSTRAINT awcms_ssk_duty_order_cost_lines_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_cost_lines_member_idx
  ON awcms_ssk_duty_order_cost_lines (tenant_id, duty_order_id, member_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_cost_lines_created_by_idx
  ON awcms_ssk_duty_order_cost_lines (tenant_id, created_by);

-- 5. RLS on, always: ENABLE and FORCE, before any policy exists ------------------------
ALTER TABLE awcms_ssk_staff_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_staff_positions FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_destinations FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_cost_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_cost_lines FORCE ROW LEVEL SECURITY;

-- 6. Privileges ---------------------------------------------------------------------------
-- Destinations and cost lines are replaced as sets: INSERT and DELETE, never UPDATE
-- (a trigger of `sql/9013` refuses UPDATE for every role). Staff positions are read
-- only for now. The executors of a draft are replaced too, so DELETE is granted on
-- that one table again; the guard refuses it outside a draft.
REVOKE ALL ON
  awcms_ssk_staff_positions, awcms_ssk_duty_order_destinations,
  awcms_ssk_duty_order_cost_lines
FROM PUBLIC;

REVOKE ALL ON
  awcms_ssk_staff_positions, awcms_ssk_duty_order_destinations,
  awcms_ssk_duty_order_cost_lines
FROM awcms_worker;

REVOKE ALL ON
  awcms_ssk_staff_positions, awcms_ssk_duty_order_destinations,
  awcms_ssk_duty_order_cost_lines
FROM awcms_app;

GRANT SELECT ON awcms_ssk_staff_positions TO awcms_app;
GRANT SELECT, INSERT, DELETE ON
  awcms_ssk_duty_order_destinations, awcms_ssk_duty_order_cost_lines
TO awcms_app;
GRANT DELETE ON awcms_ssk_duty_order_members TO awcms_app;
