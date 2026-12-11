-- Remove card details staff typed into Launch27 notes from logged webhook payloads:
-- drop customer_notes and mask card-like digit runs inside text values only.
CREATE OR REPLACE FUNCTION crm_scrub_jsonb(j jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  CASE jsonb_typeof(j)
    WHEN 'object' THEN
      RETURN coalesce((SELECT jsonb_object_agg(k, crm_scrub_jsonb(v)) FROM jsonb_each(j) AS e(k, v) WHERE lower(k) NOT IN ('customer_notes', 'customer notes')), '{}'::jsonb);
    WHEN 'array' THEN
      RETURN coalesce((SELECT jsonb_agg(crm_scrub_jsonb(v) ORDER BY n) FROM jsonb_array_elements(j) WITH ORDINALITY AS a(v, n)), '[]'::jsonb);
    WHEN 'string' THEN
      RETURN to_jsonb(regexp_replace(j #>> '{}', '[0-9]([ -]?[0-9]){12,18}', '[card removed]', 'g'));
    ELSE
      RETURN j;
  END CASE;
END;
$$;

UPDATE "WebhookEvent" SET "body" = crm_scrub_jsonb("body") WHERE "source" = 'launch27';

DROP FUNCTION crm_scrub_jsonb(jsonb);
