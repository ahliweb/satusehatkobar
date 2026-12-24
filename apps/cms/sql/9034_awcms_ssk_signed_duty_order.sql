-- `ssk`: a duty order is signed together with its ST (issue #288, REQ-027, ALG-002 rule 6).
-- Builds on `sql/9018` (the transition guard, which allows the edge), `sql/9025` (the
-- scanner's seat) and `sql/9027` (the columns the worker reads).
--
-- The scanner signed the ST and left its duty order `issued` for good, and nothing kept a
-- request from writing `signed` on an order that has no scan. What this file makes the
-- DATABASE decide:
--
--   1. A duty order goes from `issued` to `signed` only in the scanner's seat (a session
--      with no acting user) and only once its ST is signed. A signed travel order does not
--      count.
--   2. A transaction that signs an ST signs its duty order too, or it does not commit.
--   3. `awcms_worker` writes the status of a duty order, no other column, and only that one
--      edge. The transition guard asks a session without an acting user for no decision and
--      no office, so without the policy below the worker could also revoke an order.
--
-- The orders whose ST was signed before this file are corrected once, at the end.

-- 1. The edge --------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_order_signing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF awcms_ssk_ctx_actor() IS NOT NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [SIGN_RESERVED] a duty order becomes signed when the scan of its ST is clean, not by a request'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM awcms_ssk_documents d
    WHERE d.tenant_id = NEW.tenant_id AND d.duty_order_id = NEW.id
      AND d.document_type = 'st' AND d.status = 'signed'
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [ST_NOT_SIGNED] a duty order is signed only once its ST is'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_orders_signing_guard
  BEFORE UPDATE OF status ON awcms_ssk_duty_orders
  FOR EACH ROW
  WHEN (OLD.status = 'issued' AND NEW.status = 'signed')
  EXECUTE FUNCTION awcms_ssk_guard_order_signing();

-- 2. Together, at commit ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_check_st_signing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  -- `revoked`: the order was signed and revoked in the same transaction.
  IF NOT EXISTS (
    SELECT 1 FROM awcms_ssk_duty_orders o
    WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.duty_order_id
      AND o.status IN ('signed', 'revoked')
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [ORDER_NOT_SIGNED] signing an ST signs its duty order'
      USING ERRCODE = '55000';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER awcms_ssk_documents_signing_check
  AFTER UPDATE ON awcms_ssk_documents
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.document_type = 'st' AND OLD.status = 'issued' AND NEW.status = 'signed')
  EXECUTE FUNCTION awcms_ssk_check_st_signing();

-- 3. The worker ------------------------------------------------------------------------------
-- The guard above runs as the caller and looks for the ST of the order.
GRANT SELECT (duty_order_id, document_type) ON awcms_ssk_documents TO awcms_worker;
GRANT UPDATE (status) ON awcms_ssk_duty_orders TO awcms_worker;

CREATE POLICY awcms_ssk_duty_orders_worker_signs ON awcms_ssk_duty_orders
  AS RESTRICTIVE FOR UPDATE TO awcms_worker
  USING (status = 'issued')
  WITH CHECK (status = 'signed');

-- 4. Orders whose ST is already signed -------------------------------------------------------
UPDATE awcms_ssk_duty_orders o
SET status = 'signed'
WHERE o.status = 'issued'
  AND EXISTS (
    SELECT 1 FROM awcms_ssk_documents d
    WHERE d.tenant_id = o.tenant_id AND d.duty_order_id = o.id
      AND d.document_type = 'st' AND d.status = 'signed'
  );
