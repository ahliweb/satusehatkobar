-- `ssk` submission and round formation: schema (issue S1/15, ADR-SSK-0002).
--
-- What S1/12 wrote into a round was the FULL snapshot: the employee number of every
-- executor and every cost line with its amount. The round is readable by anyone who
-- can read the duty order, so the cost permission (REQ-034) and the masking of the
-- employee number (REQ-035) held only in the API. This file closes that gap in the
-- database:
--
--   - the snapshot a round keeps is MASKED and carries no money (a CHECK refuses
--     any other shape);
--   - what was taken out lives in `awcms_ssk_duty_order_round_parts`, one row per
--     kind: `costs` (read only by a request made with a cost permission) and
--     `identities` (the full employee numbers, read only by a request made with
--     `ssk.documents.read`); `sql/9016` holds the policies;
--   - `content_sha256` stays the SHA-256 of the FULL canonical snapshot, which is
--     the masked snapshot plus the two parts put back
--     (`domain/duty-order-snapshot.ts`, `reconstructRoundSnapshot`).
--
-- The rest of the file is the schema for the other half of the slice: the section
-- of a round that changed (TST-020-2), the holder planned for a step (the timeline),
-- and the cancellation of a duty order (REQ-012). Rows written by S1/12 are split
-- once at the end, by the same function that the tests run against a legacy shape.

-- 1. Pure helpers ---------------------------------------------------------------------
-- The same mask as `maskEmployeeNumber` in `domain/duty-order-snapshot.ts`: all but
-- the last four characters hidden; a value of eight characters or fewer hidden whole.
CREATE OR REPLACE FUNCTION awcms_ssk_mask_employee_number(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE
    WHEN p_value IS NULL OR btrim(p_value) = '' THEN NULL
    WHEN char_length(btrim(p_value)) <= 8
      THEN repeat('•', char_length(btrim(p_value)))
    ELSE repeat('•', char_length(btrim(p_value)) - 4) || right(btrim(p_value), 4)
  END
$$;

-- Splits a full snapshot (the S1/12 shape) into the masked snapshot, the
-- identities part and the costs part. Pure; the migration below and the tests both
-- call it.
CREATE OR REPLACE FUNCTION awcms_ssk_split_round_snapshot(p_snapshot jsonb)
RETURNS TABLE (masked jsonb, identities jsonb, costs jsonb)
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    (p_snapshot - 'costs') || jsonb_build_object(
      'members',
      coalesce(
        (SELECT jsonb_agg(
                  (t.m - 'employeeNumber') || jsonb_build_object(
                    'nipMasked',
                    awcms_ssk_mask_employee_number(t.m ->> 'employeeNumber')
                  )
                  ORDER BY t.ord
                )
         FROM jsonb_array_elements(p_snapshot -> 'members')
              WITH ORDINALITY AS t (m, ord)),
        '[]'::jsonb
      )
    ),
    coalesce(
      (SELECT jsonb_agg(
                jsonb_build_object(
                  'sortNo', t.m -> 'sortNo',
                  'employeeNumber', t.m -> 'employeeNumber'
                )
                ORDER BY t.ord
              )
       FROM jsonb_array_elements(p_snapshot -> 'members')
            WITH ORDINALITY AS t (m, ord)),
      '[]'::jsonb
    ),
    coalesce(
      p_snapshot -> 'costs',
      jsonb_build_object('lines', '[]'::jsonb, 'total', '0.00')
    )
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_mask_employee_number(text) TO awcms_app;
GRANT EXECUTE ON FUNCTION awcms_ssk_split_round_snapshot(jsonb) TO awcms_app;

-- 2. The parts of a round ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_duty_order_round_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  round_id uuid NOT NULL,
  -- Copy of the round's duty order, kept equal by the composite key below, so the
  -- policies reach the duty order without reading the rounds table.
  duty_order_id uuid NOT NULL,
  part_kind text NOT NULL,
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_duty_order_round_parts_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_round_parts_kind_key UNIQUE (round_id, part_kind),
  CONSTRAINT awcms_ssk_duty_order_round_parts_kind_check
    CHECK (part_kind IN ('costs', 'identities')),
  CONSTRAINT awcms_ssk_duty_order_round_parts_shape_check
    CHECK (
      (part_kind = 'identities' AND jsonb_typeof(content) = 'array')
      OR (part_kind = 'costs' AND jsonb_typeof(content) = 'object')
    ),
  CONSTRAINT awcms_ssk_duty_order_round_parts_round_fkey
    FOREIGN KEY (tenant_id, round_id, duty_order_id)
    REFERENCES awcms_ssk_duty_order_rounds (tenant_id, id, duty_order_id),
  CONSTRAINT awcms_ssk_duty_order_round_parts_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_round_parts_order_idx
  ON awcms_ssk_duty_order_round_parts (tenant_id, duty_order_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_round_parts_round_idx
  ON awcms_ssk_duty_order_round_parts (tenant_id, round_id, duty_order_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_round_parts_created_by_idx
  ON awcms_ssk_duty_order_round_parts (tenant_id, created_by);

-- RLS on, always. FORCE is applied after the one-time split below.
ALTER TABLE awcms_ssk_duty_order_round_parts ENABLE ROW LEVEL SECURITY;

-- Append-only: INSERT and SELECT for the runtime role, nothing for the worker.
REVOKE ALL ON awcms_ssk_duty_order_round_parts FROM PUBLIC;
REVOKE ALL ON awcms_ssk_duty_order_round_parts FROM awcms_worker;
REVOKE ALL ON awcms_ssk_duty_order_round_parts FROM awcms_app;
GRANT SELECT, INSERT ON awcms_ssk_duty_order_round_parts TO awcms_app;

-- 3. Columns of the other tables ------------------------------------------------------
-- The sections of the content that differ from the previous round (TST-020-2). No
-- value is kept, only the names, so the column is as harmless as the round itself.
ALTER TABLE awcms_ssk_duty_order_rounds
  ADD COLUMN IF NOT EXISTS changed_sections text[] NOT NULL DEFAULT '{}';
ALTER TABLE awcms_ssk_duty_order_rounds
  ADD CONSTRAINT awcms_ssk_duty_order_rounds_sections_check
  CHECK (changed_sections <@ ARRAY['basics', 'members', 'destinations', 'costs']::text[]);

-- The holder planned for a step when the round was formed (ALG-003 step 4); the
-- decision of S1/16 still checks the holder again at its own moment.
ALTER TABLE awcms_ssk_approval_steps
  ADD COLUMN IF NOT EXISTS planned_holder_id uuid;
ALTER TABLE awcms_ssk_approval_steps
  ADD CONSTRAINT awcms_ssk_approval_steps_planned_holder_fkey
  FOREIGN KEY (tenant_id, planned_holder_id)
  REFERENCES awcms_ssk_office_holders (tenant_id, id);
ALTER TABLE awcms_ssk_approval_steps
  ADD CONSTRAINT awcms_ssk_approval_steps_planned_holder_check
  CHECK (planned_holder_id IS NULL OR state <> 'skipped');
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_steps_planned_holder_idx
  ON awcms_ssk_approval_steps (tenant_id, planned_holder_id);

-- The cancellation of a duty order: who, when and why (REQ-012). All three are set
-- together, only on a cancelled order.
ALTER TABLE awcms_ssk_duty_orders
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid;
ALTER TABLE awcms_ssk_duty_orders
  ADD CONSTRAINT awcms_ssk_duty_orders_cancel_check
  CHECK (
    (cancel_reason IS NULL) = (cancelled_at IS NULL)
    AND (cancelled_at IS NULL) = (cancelled_by IS NULL)
    AND (cancel_reason IS NULL OR status = 'cancelled')
    AND (cancel_reason IS NULL OR char_length(btrim(cancel_reason)) BETWEEN 10 AND 1000)
  );
ALTER TABLE awcms_ssk_duty_orders
  ADD CONSTRAINT awcms_ssk_duty_orders_cancelled_by_fkey
  FOREIGN KEY (tenant_id, cancelled_by)
  REFERENCES awcms_tenant_users (tenant_id, id);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_orders_cancelled_by_idx
  ON awcms_ssk_duty_orders (tenant_id, cancelled_by);

-- 4. Split the rounds S1/12 wrote ------------------------------------------------------
-- The owner of the tables is not bound by the policies while FORCE is off, and the
-- append-only trigger of the rounds is lifted for this one statement only. The split
-- is idempotent: a round whose snapshot is already masked is left alone.
ALTER TABLE awcms_ssk_duty_order_rounds NO FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_rounds
  DISABLE TRIGGER awcms_ssk_duty_order_rounds_append_only;

INSERT INTO awcms_ssk_duty_order_round_parts (
  tenant_id, round_id, duty_order_id, part_kind, content, created_by
)
SELECT r.tenant_id, r.id, r.duty_order_id, 'identities', s.identities, r.created_by
FROM awcms_ssk_duty_order_rounds r
CROSS JOIN LATERAL awcms_ssk_split_round_snapshot(r.snapshot) s
WHERE r.snapshot @? '$.members[*].employeeNumber'
   OR r.snapshot @? '$.costs'
ON CONFLICT (round_id, part_kind) DO NOTHING;

INSERT INTO awcms_ssk_duty_order_round_parts (
  tenant_id, round_id, duty_order_id, part_kind, content, created_by
)
SELECT r.tenant_id, r.id, r.duty_order_id, 'costs', s.costs, r.created_by
FROM awcms_ssk_duty_order_rounds r
CROSS JOIN LATERAL awcms_ssk_split_round_snapshot(r.snapshot) s
WHERE r.snapshot @? '$.members[*].employeeNumber'
   OR r.snapshot @? '$.costs'
ON CONFLICT (round_id, part_kind) DO NOTHING;

UPDATE awcms_ssk_duty_order_rounds r
SET snapshot = (SELECT s.masked FROM awcms_ssk_split_round_snapshot(r.snapshot) s)
WHERE r.snapshot @? '$.members[*].employeeNumber'
   OR r.snapshot @? '$.costs';

ALTER TABLE awcms_ssk_duty_order_rounds
  ENABLE TRIGGER awcms_ssk_duty_order_rounds_append_only;
ALTER TABLE awcms_ssk_duty_order_rounds FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_round_parts FORCE ROW LEVEL SECURITY;

-- A round never holds an employee number or an amount again: the database refuses
-- any snapshot that does.
ALTER TABLE awcms_ssk_duty_order_rounds
  ADD CONSTRAINT awcms_ssk_duty_order_rounds_snapshot_masked_check
  CHECK (
    NOT (snapshot @? '$.members[*].employeeNumber')
    AND NOT (snapshot @? '$.costs')
  );
