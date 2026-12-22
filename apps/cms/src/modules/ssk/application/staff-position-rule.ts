/**
 * Which recorded position of a person counts today (REQ-078). One text for every
 * reader, so the letters, the staff picker and the list of positions agree.
 *
 * The texts are SQL conditions with no value in them. A query that uses one names the
 * position `sp`, and the unit the person works in now `pu`.
 */

/** Today in Asia/Jakarta, as a date, computed by the database so one clock decides. */
export const TODAY_WIB = "(now() AT TIME ZONE 'Asia/Jakarta')::date";

/** Not voided, and today lies in `[effective_from, effective_to)`. */
export const POSITION_COVERS_TODAY = `(
  sp.voided_at IS NULL
  AND sp.effective_from <= ${TODAY_WIB}
  AND (sp.effective_to IS NULL OR sp.effective_to > ${TODAY_WIB})
)`;

/**
 * The position in force: it covers today and was recorded for the unit the person
 * works in now. One that was recorded for a former unit does not count, so a letter
 * never prints an office the person has left (TST-078-6).
 */
export const POSITION_IN_FORCE = `(
  ${POSITION_COVERS_TODAY} AND sp.unit_id = pu.id
)`;
