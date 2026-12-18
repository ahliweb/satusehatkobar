/**
 * How long an approval step may wait before the queue marks it late (REQ-021,
 * owner decision OD-07).
 *
 * Pure: no database and no clock of its own. A step is late when it has been open
 * longer than its limit of working days, Monday to Friday. The limit is the
 * `max_wait_work_days` of the step of the flow it was formed from, or two working
 * days when that is empty. Public holidays are not counted as non-working days: no
 * holiday calendar exists, and inventing one would invent a rule the owner has not
 * made. The mark is only a mark: it opens no shortcut and skips no step.
 *
 * The working day is counted in Asia/Jakarta, which has no daylight saving time, so a
 * fixed offset of seven hours is exact.
 */
export const DEFAULT_MAX_WAIT_WORK_DAYS = 2;

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The instant `days` working days after `from`, at the same time of day in Jakarta:
 * each day moved forward that is a Saturday or a Sunday does not count.
 */
export function addWorkDays(from: Date, days: number): Date {
  let local = from.getTime() + JAKARTA_OFFSET_MS;
  let remaining = days;

  while (remaining > 0) {
    local += DAY_MS;

    // The shifted instant read as UTC is the Jakarta wall clock.
    const weekday = new Date(local).getUTCDay();

    if (weekday !== 0 && weekday !== 6) {
      remaining -= 1;
    }
  }

  return new Date(local - JAKARTA_OFFSET_MS);
}

/** True when the step, open since `openedAt`, has waited past its limit at `now`. */
export function isStepLate(
  openedAt: Date,
  now: Date,
  maxWaitWorkDays: number | null
): boolean {
  const limit = maxWaitWorkDays ?? DEFAULT_MAX_WAIT_WORK_DAYS;

  return now.getTime() > addWorkDays(openedAt, limit).getTime();
}
