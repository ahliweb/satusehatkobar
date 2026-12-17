/**
 * When an office holder's term is in effect (REQ-031, ALG-003 step 4): the term is
 * `[effectiveFrom, end)`, `effectiveTo` is EXCLUSIVE, and a revoked term ends at the
 * earlier of `effectiveTo` and `revokedAt`. The database holds the same rule in the
 * exclusion constraint of `sql/9004`.
 */
import { describe, expect, test } from "bun:test";

import {
  termEnd,
  termIsInEffect,
  termsOverlap,
  type HolderTerm
} from "../src/modules/ssk/domain/office-holder-range";

const d = (value: string) => new Date(`${value}T00:00:00Z`);
const term = (
  from: string,
  to: string | null,
  revoked: string | null = null
): HolderTerm => ({
  effectiveFrom: d(from),
  effectiveTo: to ? d(to) : null,
  revokedAt: revoked ? d(revoked) : null
});

describe("termIsInEffect", () => {
  test("TST-031-1: a Plh from the 3rd to the 7th (end exclusive on the 8th) holds on those days, not on the 8th", () => {
    const plh = term("2027-03-03", "2027-03-08");

    expect(termIsInEffect(plh, d("2027-03-02"))).toBe(false);
    expect(termIsInEffect(plh, d("2027-03-03"))).toBe(true);
    expect(termIsInEffect(plh, new Date("2027-03-07T23:59:59Z"))).toBe(true);
    expect(termIsInEffect(plh, d("2027-03-08"))).toBe(false);
  });

  test("an open-ended term holds from its start on", () => {
    expect(termIsInEffect(term("2027-01-01", null), d("2030-01-01"))).toBe(
      true
    );
    expect(termIsInEffect(term("2027-01-01", null), d("2026-12-31"))).toBe(
      false
    );
  });

  test("a revoked term ends at the earlier of the two ends", () => {
    const revokedEarly = term("2027-01-01", "2027-12-01", "2027-03-01");
    const endedFirst = term("2027-01-01", "2027-02-01", "2027-03-01");

    expect(termEnd(revokedEarly)).toEqual(d("2027-03-01"));
    expect(termEnd(endedFirst)).toEqual(d("2027-02-01"));
    expect(termIsInEffect(revokedEarly, d("2027-03-01"))).toBe(false);
    expect(termIsInEffect(revokedEarly, d("2027-02-28"))).toBe(true);
  });
});

describe("termsOverlap", () => {
  test("TST-031-2: two definitive terms that share a day overlap", () => {
    expect(
      termsOverlap(
        term("2027-01-01", "2027-06-01"),
        term("2027-03-01", "2027-09-01")
      )
    ).toBe(true);
    expect(
      termsOverlap(term("2027-01-01", null), term("2030-01-01", null))
    ).toBe(true);
  });

  test("terms that touch end to start do not overlap (the end is exclusive)", () => {
    expect(
      termsOverlap(term("2027-01-01", "2027-06-01"), term("2027-06-01", null))
    ).toBe(false);
    expect(
      termsOverlap(term("2027-06-01", null), term("2027-01-01", "2027-06-01"))
    ).toBe(false);
  });

  test("a revoked term stops overlapping from its revocation; one revoked before it began overlaps nothing", () => {
    const old = term("2027-01-01", null, "2027-03-01");

    expect(termsOverlap(old, term("2027-03-01", null))).toBe(false);
    expect(termsOverlap(old, term("2027-02-01", "2027-04-01"))).toBe(true);
    expect(
      termsOverlap(
        term("2027-05-01", null, "2027-04-01"),
        term("2027-04-15", "2027-06-01")
      )
    ).toBe(false);
  });
});
