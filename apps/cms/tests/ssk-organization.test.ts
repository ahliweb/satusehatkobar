/**
 * The unit kinds exist in three places that must agree (issue S1/03, ALG-007):
 *
 *   1. `docs/ssk/spec/organization.yaml`  - the single source,
 *   2. `src/modules/ssk/domain/organization.ts` - the code's copy,
 *   3. `docs/ssk/kontrak/openapi.yaml` (`UnitKind`, `RoleKey`, `Capacity`) - the API enums.
 *
 * (The database function `awcms_ssk_unit_kind_rules()` is held equal to the code's
 * copy by `tests/integration/ssk-master-data-db.integration.test.ts`.)
 *
 * Pure: reads files, touches no database. A value that waits for the owner (the
 * UPTD kinds, status "usulan") is data in the spec, never a rule in code; the
 * kinds are listed here because the spec lists them.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "bun:test";
import { YAML } from "bun";

import {
  SSK_CAPACITIES,
  SSK_ORG_LEVELS,
  SSK_ROLE_KEYS,
  SSK_UNIT_KINDS,
  capacityNeedsEnd,
  unitKindRule
} from "../src/modules/ssk/domain/organization";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..");

type SpecKind = {
  id: string;
  org_level: string;
  parents: string[];
  is_institution: boolean;
  service_area: string;
};

const spec = YAML.parse(
  readFileSync(path.join(REPO_ROOT, "docs/ssk/spec/organization.yaml"), "utf8")
) as { org_levels: { id: string }[]; unit_kinds: SpecKind[] };
const contract = YAML.parse(
  readFileSync(path.join(REPO_ROOT, "docs/ssk/kontrak/openapi.yaml"), "utf8")
) as { components: { schemas: Record<string, { enum?: string[] }> } };

describe("the unit kinds: spec, code and contract agree", () => {
  test("every kind of the spec is in the code with the same level, parents, institution flag and work area", () => {
    expect(
      SSK_UNIT_KINDS.map((kind) => ({
        id: kind.id as string,
        org_level: kind.orgLevel as string,
        parents: [...kind.parents] as string[],
        is_institution: kind.isInstitution,
        service_area: kind.serviceArea as string
      }))
    ).toEqual(
      spec.unit_kinds.map((kind) => ({
        id: kind.id,
        org_level: kind.org_level,
        parents: kind.parents,
        is_institution: kind.is_institution,
        service_area: kind.service_area
      }))
    );
  });

  test("the organisation levels match the spec", () => {
    expect([...SSK_ORG_LEVELS] as string[]).toEqual(
      spec.org_levels.map((level) => level.id)
    );
  });

  test("the contract's enums are the code's lists", () => {
    const enums = contract.components.schemas;

    expect(enums.UnitKind!.enum).toEqual(SSK_UNIT_KINDS.map((kind) => kind.id));
    // KNOWN GAP (reported in S1/03): the contract's `RoleKey` also lists
    // `commitment_officer` (the SPD issuer of ALG-003 step 3, a later slice), but the
    // data model (`awcms_ssk_office_holders.role_key`) and `sql/9001`'s CHECK list only
    // the five approval roles. Until the owner decides how that role is stored, the
    // register takes the five and answers 400 for the sixth. This assertion pins the
    // gap so closing it (either way) is a deliberate change.
    expect(enums.RoleKey!.enum).toEqual([
      ...SSK_ROLE_KEYS,
      "commitment_officer"
    ]);
    expect(enums.Capacity!.enum).toEqual([...SSK_CAPACITIES]);
  });

  test("the structure is sound: parents exist, only a top kind has none, an institution has no parent in its own level", () => {
    const ids = new Set(SSK_UNIT_KINDS.map((kind) => kind.id));

    for (const kind of SSK_UNIT_KINDS) {
      for (const parent of kind.parents) {
        expect(ids.has(parent)).toBe(true);
      }

      // A kind with no parent is the top of the tree: only the dinas.
      expect(kind.parents.length === 0).toBe(kind.id === "dinas");

      // A kind that is not an institution sits inside its parent's level.
      if (!kind.isInstitution) {
        for (const parent of kind.parents) {
          expect(unitKindRule(parent)!.orgLevel).toBe(kind.orgLevel);
        }
      }
    }
  });

  test("an unknown kind has no rule; Plt and Plh always need an end", () => {
    expect(unitKindRule("kerajaan")).toBeNull();
    expect(capacityNeedsEnd("definitive")).toBe(false);
    expect(capacityNeedsEnd("acting_vacant")).toBe(true);
    expect(capacityNeedsEnd("acting_absent")).toBe(true);
  });
});
