-- `ssk`: letters of an order with several executors (issue #299, REQ-026, ALG-004).
-- Builds on `sql/9021` and replaces one function of it; no table, policy or grant changes.
--
-- An order with a cost gets one SPD per executor, so one transaction takes several numbers
-- of the same series. The check that closes a series at commit is queued once per number,
-- and `NEW` holds the counter as it was when that number was taken. Compared with the
-- highest number of the whole transaction, every number but the last one looked like a
-- gap, and an order with a cost and two executors could never be issued.
--
-- The check now reads the counter as the transaction leaves it. A counter that moved
-- without a number behind it is still refused, and so is a series that the session cannot
-- read.
CREATE OR REPLACE FUNCTION awcms_ssk_check_number_sequence_closed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM awcms_ssk_number_sequences s
    WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.id
      AND s.last_value = (
        SELECT coalesce(max(n.value), 0)
        FROM awcms_ssk_document_numbers n
        WHERE n.tenant_id = s.tenant_id AND n.sequence_id = s.id
      )
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_GAP] the counter of a series is not the highest number written'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;
