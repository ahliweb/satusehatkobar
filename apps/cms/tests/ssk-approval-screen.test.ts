/**
 * The pure rules of the approval flow screen (UI-11, issue S1/05) and of the
 * version standing both new screens share: which version is in force on a day,
 * how the steps of a form become the steps of a request, and that the screen's
 * constants are the contract's enums. The screen itself runs in a browser against
 * the contract mock: `tests/ssk-mock/ssk-approval-template.e2e.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "bun:test";
import { YAML } from "bun";

import {
  SSK_POLICY_CONDITIONS,
  SSK_POLICY_MAX_STEPS,
  SSK_POLICY_STEP_ROLES,
  SSK_POLICY_UNIT_SOURCES,
  type SskPolicy,
  type SskPolicyStep
} from "../src/lib/ui/ssk-api-client";
import {
  buildPolicySteps,
  orderPolicies,
  policyVersionState,
  splitSteps
} from "../src/lib/ui/ssk-approval-screen";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..");
const contract = YAML.parse(
  readFileSync(path.join(REPO_ROOT, "docs/ssk/kontrak/openapi.yaml"), "utf8")
) as {
  components: {
    schemas: Record<
      string,
      {
        enum?: string[];
        properties?: Record<string, { enum?: string[]; maxItems?: number }>;
      }
    >;
  };
};
const schemas = contract.components.schemas;

const step = (over: Partial<SskPolicyStep>): SskPolicyStep => ({
  stepNo: 1,
  roleKey: "unit_head",
  unitSource: "own_unit",
  condition: "always",
  isFinal: false,
  maxWaitWorkDays: null,
  ...over
});

const policy = (over: Partial<SskPolicy>): SskPolicy => ({
  id: "p",
  orgLevel: "dinas",
  version: 1,
  status: "published",
  effectiveFrom: "2027-01-01",
  draftedByMe: false,
  steps: [step({ isFinal: true })],
  ...over
});

describe("which version of the flow is in force", () => {
  const v1 = policy({ id: "v1", version: 1, effectiveFrom: "2027-01-01" });
  const v2 = policy({ id: "v2", version: 2, effectiveFrom: "2027-04-01" });
  const draft = policy({
    id: "d",
    version: 3,
    status: "draft",
    effectiveFrom: null
  });
  const all = [v1, v2, draft];
  const state = (entry: SskPolicy, day: string) =>
    policyVersionState(entry, all, day);

  test("TST-032-1 a version published for a later date leaves the one in force alone", () => {
    expect(state(v1, "2027-02-01")).toBe("inForce");
    expect(state(v2, "2027-02-01")).toBe("scheduled");
  });

  test("the later version takes over on its day and the earlier one is replaced", () => {
    expect(state(v2, "2027-04-01")).toBe("inForce");
    expect(state(v1, "2027-04-01")).toBe("replaced");
  });

  test("a draft stays a draft whatever the day", () => {
    expect(state(draft, "2030-01-01")).toBe("draft");
  });

  test("a retired version is never in force", () => {
    const retired = policy({ id: "r", status: "retired" });

    expect(policyVersionState(retired, [retired, v1], "2027-02-01")).toBe(
      "retired"
    );
  });

  test("two published versions of one day: the higher version is in force", () => {
    const a = policy({ id: "a", version: 4, effectiveFrom: "2027-06-01" });
    const b = policy({ id: "b", version: 5, effectiveFrom: "2027-06-01" });

    expect(policyVersionState(b, [a, b], "2027-06-01")).toBe("inForce");
    expect(policyVersionState(a, [a, b], "2027-06-01")).toBe("replaced");
  });

  test("a version is judged only against the versions of its own level", () => {
    const other = policy({
      id: "o",
      orgLevel: "puskesmas",
      version: 1,
      effectiveFrom: "2027-03-01"
    });

    expect(policyVersionState(v1, [v1, other], "2027-04-01")).toBe("inForce");
  });
});

describe("orderPolicies", () => {
  test("lists levels in the order of the organization chart, newest version first", () => {
    const ordered = orderPolicies([
      policy({ id: "a", orgLevel: "puskesmas", version: 1 }),
      policy({ id: "b", orgLevel: "dinas", version: 1 }),
      policy({ id: "c", orgLevel: "dinas", version: 2 })
    ]);

    expect(ordered.map((entry) => entry.id)).toEqual(["c", "b", "a"]);
  });
});

describe("the steps of the form", () => {
  test("splitSteps takes the highest step as the last one", () => {
    const { regular, last } = splitSteps([
      step({ stepNo: 3, isFinal: true, roleKey: "final_approver" }),
      step({ stepNo: 1 }),
      step({ stepNo: 2, roleKey: "finance_verifier" })
    ]);

    expect(regular.map((entry) => entry.stepNo)).toEqual([1, 2]);
    expect(last?.roleKey).toBe("final_approver");
  });

  test("splitSteps of a version without steps has no last step", () => {
    expect(splitSteps([])).toEqual({ regular: [], last: null });
  });

  test("buildPolicySteps numbers from 1 and makes the last one the final approver, always", () => {
    const steps = buildPolicySteps(
      [
        {
          roleKey: "unit_head",
          unitSource: "own_unit",
          condition: "has_cost",
          maxWaitWorkDays: 3
        }
      ],
      {
        roleKey: "final_approver",
        unitSource: "institution",
        maxWaitWorkDays: null
      }
    );

    expect(steps.map((entry) => [entry.stepNo, entry.isFinal])).toEqual([
      [1, false],
      [2, true]
    ]);
    expect(steps[1]!.condition).toBe("always");
    expect(steps[0]!.maxWaitWorkDays).toBe(3);
  });

  test("a flow with no step before the last is one step long", () => {
    expect(
      buildPolicySteps([], {
        roleKey: "final_approver",
        unitSource: "institution",
        maxWaitWorkDays: null
      })
    ).toHaveLength(1);
  });
});

describe("the screen's constants are the contract's enums", () => {
  test("the unit sources and the conditions", () => {
    expect([...SSK_POLICY_UNIT_SOURCES] as string[]).toEqual(
      schemas.PolicyStep!.properties!.unitSource!.enum!
    );
    expect([...SSK_POLICY_CONDITIONS] as string[]).toEqual(
      schemas.PolicyStep!.properties!.condition!.enum!
    );
  });

  test("the roles a step can hold are the contract's roles, less the commitment officer the register does not store", () => {
    const roles = schemas.RoleKey!.enum!.filter(
      (role) => role !== "commitment_officer"
    );

    expect([...SSK_POLICY_STEP_ROLES] as string[]).toEqual(roles);
  });

  test("a flow takes at most as many steps as the contract allows", () => {
    expect(SSK_POLICY_MAX_STEPS as number).toBe(
      schemas.PolicyWrite!.properties!.steps!.maxItems!
    );
  });
});
