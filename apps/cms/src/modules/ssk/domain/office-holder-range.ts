/**
 * When an office holder's term is in effect (REQ-031, ALG-003 step 4).
 *
 * A term is the half-open interval `[effectiveFrom, end)`. `effectiveTo` is
 * EXCLUSIVE: a Plh whose `effectiveTo` is the start of the 8th holds the office
 * until the end of the 7th and not at the very instant the 8th begins. A term
 * that is revoked ends at the earlier of `effectiveTo` and `revokedAt`.
 *
 * The database holds the same rule in the exclusion constraint
 * `awcms_ssk_office_holders_definitive_overlap_excl` (`sql/9004`), which uses
 * `tstzrange(effective_from, end, '[)')`.
 */
export type HolderTerm = {
  effectiveFrom: Date;
  effectiveTo: Date | null;
  revokedAt: Date | null;
};

/** The instant the term stops being in effect; `null` when it has no end. */
export function termEnd(term: HolderTerm): Date | null {
  const ends = [term.effectiveTo, term.revokedAt].filter(
    (value): value is Date => value !== null
  );

  if (ends.length === 0) {
    return null;
  }

  return new Date(Math.min(...ends.map((value) => value.getTime())));
}

/** `true` when the term is in effect at the instant `at` (start inclusive, end exclusive). */
export function termIsInEffect(term: HolderTerm, at: Date): boolean {
  const end = termEnd(term);

  return (
    term.effectiveFrom.getTime() <= at.getTime() &&
    (end === null || at.getTime() < end.getTime())
  );
}

/** `true` when two terms share at least one instant. An empty term (end at or before start) overlaps nothing. */
export function termsOverlap(a: HolderTerm, b: HolderTerm): boolean {
  const aEnd = termEnd(a);
  const bEnd = termEnd(b);
  const aEmpty = aEnd !== null && aEnd.getTime() <= a.effectiveFrom.getTime();
  const bEmpty = bEnd !== null && bEnd.getTime() <= b.effectiveFrom.getTime();

  if (aEmpty || bEmpty) {
    return false;
  }

  const aStartsBeforeBEnds =
    bEnd === null || a.effectiveFrom.getTime() < bEnd.getTime();
  const bStartsBeforeAEnds =
    aEnd === null || b.effectiveFrom.getTime() < aEnd.getTime();

  return aStartsBeforeBEnds && bStartsBeforeAEnds;
}
