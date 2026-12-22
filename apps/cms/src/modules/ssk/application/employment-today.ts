/**
 * Where an employee works today, and whether they still do (ALG-007 item 6). One text
 * for every reader in the application; `sql/9030` holds the same rule for the database.
 *
 * The personnel module takes a transfer or an ending ahead of its day. It then closes
 * the running term and writes the next one at once, and stamps `terminated_on`. So the
 * term without an end is the last one recorded, not always the one that counts.
 *
 * The texts are SQL conditions with no value in them. A query that uses one names the
 * employment `e` and its term `t`.
 */

/** Today in Asia/Jakarta, as a date, computed by the database so one clock decides. */
export const TODAY_WIB = "(now() AT TIME ZONE 'Asia/Jakarta')::date";

/** The term that covers today: `effective_to` is the first day it no longer does. */
export const TERM_TODAY = `(
  t.status <> 'terminated'
  AND t.effective_from <= ${TODAY_WIB}
  AND (t.effective_to IS NULL OR t.effective_to > ${TODAY_WIB})
)`;

/** The employment covers today: `terminated_on` is the first day without work. */
export const EMPLOYED_TODAY = `(
  e.deleted_at IS NULL
  AND e.hired_on <= ${TODAY_WIB}
  AND (e.terminated_on IS NULL OR e.terminated_on > ${TODAY_WIB})
)`;

/**
 * Two employments cover today when someone starts in a new one before the former has
 * ended. A query that takes one of them orders by this: the newer one counts.
 */
export const NEWER_EMPLOYMENT_FIRST = "e.hired_on DESC, e.id DESC";
