-- `ssk` letter forms (issue #250, REQ-049, ALG-009).
--
-- Two fixed sections join the closed list of template blocks: `duty_form`, the body of
-- a duty letter, and `travel_form`, the ten rows of a travel order. Like the other
-- fixed sections they carry neither text nor a placeholder. Each belongs to one letter,
-- and the table refuses it on the other, as the API does (`domain/version-validation.ts`).
--
-- Every template that was valid stays valid, and no row is written. What a letter
-- prints is frozen in its own row, so letters already issued keep their content.

CREATE OR REPLACE FUNCTION awcms_ssk_template_block_valid(p_block jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(
    CASE
      WHEN jsonb_typeof(p_block) IS DISTINCT FROM 'object' THEN false
      WHEN EXISTS (
        SELECT 1 FROM jsonb_object_keys(p_block) AS k(key)
        WHERE k.key NOT IN ('kind', 'text', 'placeholder')
      ) THEN false
      WHEN p_block ->> 'kind' IN ('heading', 'text') THEN
        jsonb_typeof(p_block -> 'text') = 'string'
        AND char_length(p_block ->> 'text') BETWEEN 1 AND 2000
        AND (p_block ->> 'text') !~ '[<>]'
        AND NOT (p_block ? 'placeholder')
      WHEN p_block ->> 'kind' = 'field' THEN
        jsonb_typeof(p_block -> 'placeholder') = 'string'
        AND (p_block ->> 'placeholder') = ANY (awcms_ssk_template_placeholders())
        AND NOT (p_block ? 'text')
      WHEN p_block ->> 'kind' IN (
        'letterhead', 'duty_form', 'travel_form', 'members', 'destinations',
        'itinerary', 'initials', 'signature'
      ) THEN
        NOT (p_block ? 'text') AND NOT (p_block ? 'placeholder')
      ELSE false
    END,
    false
  )
$$;

ALTER TABLE awcms_ssk_document_templates
  ADD CONSTRAINT awcms_ssk_document_templates_form_check
    CHECK (
      NOT (document_type <> 'st'
           AND body @? '$[*] ? (@.kind == "duty_form")')
      AND NOT (document_type <> 'spd'
               AND body @? '$[*] ? (@.kind == "travel_form")')
    );
