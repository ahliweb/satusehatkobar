/**
 * The hierarchy rules of ALG-007 as pure functions: which kind may sit under
 * which, what is derived from the parent, and when an office tree is corrupt.
 *
 * The API runs these before it writes, to answer with the contract's error code
 * and the allowed parent kinds. The database repeats the same rules in the
 * trigger `awcms_ssk_guard_unit_write` (`sql/9005`), so a writer that skips the
 * API still cannot store a unit under the wrong parent.
 */
import {
  unitKindRule,
  type SskOrgLevel,
  type SskUnitKindId
} from "./organization";

export type ParentCheck =
  | {
      ok: true;
      /** Derived from the kind, never taken from the caller. */
      orgLevel: SskOrgLevel;
      /** The unit is the top of its own institution. */
      isInstitution: boolean;
    }
  | {
      ok: false;
      code: "UNKNOWN_KIND" | "PARENT_NOT_ALLOWED";
      /** The kinds that would have been accepted as the parent; empty for a top unit. */
      allowedParents: readonly SskUnitKindId[];
    };

/**
 * ALG-007 step 1 and 2. `parentKind` is the kind of the unit registered on the
 * parent office, or `null` when the parent office has no unit (or there is no
 * parent office).
 *
 * A top unit (a kind with no allowed parent, the dinas) must not sit under
 * another SSK unit; any other kind needs a parent unit of an allowed kind.
 */
export function checkParentKind(
  kind: string,
  parentKind: string | null
): ParentCheck {
  const rule = unitKindRule(kind);

  if (!rule) {
    return { ok: false, code: "UNKNOWN_KIND", allowedParents: [] };
  }

  const accepted =
    rule.parents.length === 0
      ? parentKind === null
      : parentKind !== null &&
        (rule.parents as readonly string[]).includes(parentKind);

  if (!accepted) {
    return {
      ok: false,
      code: "PARENT_NOT_ALLOWED",
      allowedParents: rule.parents
    };
  }

  return {
    ok: true,
    orgLevel: rule.orgLevel,
    isInstitution: rule.isInstitution
  };
}

/**
 * ALG-007 step 2: the institution of a unit is itself when it is a top unit of
 * an institution, otherwise the institution of its parent unit.
 */
export function deriveInstitutionOfficeId(input: {
  officeId: string;
  isInstitution: boolean;
  parentInstitutionOfficeId: string | null;
}): string | null {
  return input.isInstitution ? input.officeId : input.parentInstitutionOfficeId;
}

/** Most levels an office tree may have; a deeper chain is read as corrupt. */
export const MAX_OFFICE_DEPTH = 32;

/**
 * Whether walking from an office up through its parents comes back to an office
 * already seen (a cycle), or never ends within {@link MAX_OFFICE_DEPTH}. The
 * platform's office table has no guard against it, so a unit refuses to join such
 * a tree.
 */
export function officeAncestryIsCorrupt(
  officeId: string,
  parentOf: (officeId: string) => string | null | undefined
): boolean {
  const seen = new Set<string>([officeId]);
  let current = parentOf(officeId) ?? null;

  for (let depth = 0; current !== null; depth += 1) {
    if (seen.has(current) || depth >= MAX_OFFICE_DEPTH) {
      return true;
    }

    seen.add(current);
    current = parentOf(current) ?? null;
  }

  return false;
}

/**
 * ALG-007 step 5: the villages of a pustu or poskesdes must be part of the
 * villages of its parent puskesmas. Returns the codes that are not.
 */
export function villagesOutsideParent(
  villageCodes: readonly string[],
  parentVillageCodes: readonly string[]
): string[] {
  const parent = new Set(parentVillageCodes);

  return villageCodes.filter((code) => !parent.has(code));
}

/**
 * The reverse of step 5: villages a parent puskesmas would lose that a child
 * (pustu, poskesdes) still uses. Removing them is refused.
 */
export function villagesStillUsedByChildren(
  removed: readonly string[],
  childVillageCodes: readonly string[]
): string[] {
  const used = new Set(childVillageCodes);

  return removed.filter((code) => used.has(code));
}
