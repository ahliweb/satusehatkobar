/**
 * The clickable prototype follows docs/ssk/algoritma.md, and its committed
 * page is built from its committed source. Staff judge the flow on this page,
 * so a rule that it gets wrong would be tested as if it were the product.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as R from "../design/prototype/src/rules.js";
import { createState } from "../design/prototype/src/data.js";
import { buildPrototype } from "../tools/ssk/build-prototype.ts";

const root = new URL("..", import.meta.url).pathname;
const order = (state, code) => R.byId(state.orders, code);
const digest = (o) => R.currentRound(o).digest;
const codeOf = (work) => { try { work(); } catch (error) { return error.code; } return null; };

describe("prototype rules", () => {
  test("TST-009-1 and ALG-006: amounts are exact and rounded once", () => {
    expect(R.lineAmount("3.00", "100000.00") + R.lineAmount("1.00", "250000.00")).toBe(55000000n);
    expect(R.lineAmount("0.33", "100.01")).toBe(3300n);
  });

  test("TST-010-1: two funded orders on a touching day block", () => {
    const state = createState(), first = order(state, "ST-7K3QF"), second = order(state, "ST-9QWEH");
    Object.assign(second, { startsOn: first.endsOn, endsOn: first.endsOn, destinations: [{ place: "X1", arriveOn: first.endsOn, leaveOn: first.endsOn }] });
    expect(codeOf(() => R.submitOrder(state, second, "P1"))).toBe("MEMBER_CONFLICT");
  });

  test("TST-010-2: an unfunded overlap only warns", () => {
    const state = createState(), first = order(state, "ST-7K3QF"), second = order(state, "ST-9QWEH");
    Object.assign(second, { costs: [], startsOn: first.endsOn, endsOn: first.endsOn, destinations: [{ place: "X1", arriveOn: first.endsOn, leaveOn: first.endsOn }] });
    expect(codeOf(() => R.submitOrder(state, second, "P1"))).toBe(null);
    expect(R.conflictsOf(state, second)[0].severity).toBe("warn");
  });

  test("TST-011-2: a decision on an older round is refused", () => {
    const state = createState(), o = order(state, "ST-9QWEH"), old = digest(o);
    o.title = "Verifikasi ulang";
    R.submitOrder(state, o, "P1");
    expect(codeOf(() => R.decide(state, o, "J1", "approve", "", old))).toBe("STALE_ROUND");
  });

  test("TST-015-1 and TST-015-2: no cost skips finance, never the final approver", () => {
    const o = order(createState(), "ST-8HDPL");
    expect(R.currentRound(o).steps.map((s) => s.state)).toEqual(["approved", "approved", "skipped", "open"]);
    expect(o.status).toBe("in_review");
  });

  test("TST-016-1: a policy whose final step is conditional cannot be published", () => {
    const policy = createState().policies.find((p) => p.status === "draft");
    policy.steps.at(-1).condition = "has_cost";
    expect(codeOf(() => R.publishPolicy(policy, "P7"))).toBe("FINAL_STEP_INVALID");
  });

  test("TST-018-1: a head who travels needs a Plh, and the Plh then decides", () => {
    const state = createState(), o = order(state, "ST-9QWEH");
    o.members.push({ personId: "J1", isLead: false });
    expect(codeOf(() => R.submitOrder(state, o, "P1"))).toBe("NO_ELIGIBLE_APPROVER");
    R.assignHolder(state, { unitId: "BA", roleKey: "unit_head", personId: "J5", capacity: "acting_absent", decree: "CONTOH-SPT", from: R.TODAY, to: R.TODAY });
    R.submitOrder(state, o, "P1");
    expect(R.decisionBlock(state, o, "J1")).toContain("pembuat atau pelaksana");
    expect(R.decisionBlock(state, o, "J5")).toBe(null);
  });

  test("TST-018-2: one person never decides two steps of a round", () => {
    const state = createState(), o = order(state, "ST-2M9XA");
    R.assignHolder(state, { unitId: "DIN", roleKey: "secretary", personId: "J1", capacity: "acting_absent", decree: "CONTOH-SPT", from: R.TODAY, to: R.TODAY });
    R.decide(state, o, "J1", "approve", "", digest(o));
    expect(R.decisionBlock(state, o, "J1")).toContain("sudah memutuskan");
  });

  test("TST-020-1: resubmitting restarts at step one and keeps round one", () => {
    const state = createState(), o = order(state, "ST-9QWEH");
    R.submitOrder(state, o, "P1");
    expect(o.rounds).toHaveLength(2);
    expect(R.openStep(o).stepNo).toBe(1);
    expect(o.rounds[0].decisions.at(-1).decision).toBe("return");
  });

  test("TST-023-2, TST-024-1 and TST-026-1: numbers only at issuance, never reused", () => {
    const state = createState(), o = order(state, "ST-4BTZN"), before = state.numbers.length;
    expect(codeOf(() => R.issueDocuments(state, order(state, "ST-2M9XA"), "P6", R.TODAY))).toBe("ACCESS_DENIED");
    expect(state.numbers).toHaveLength(before);
    R.revokeDocuments(state, order(state, "ST-6VJKM"), "J4", "Tanggal salah tercetak");
    R.issueDocuments(state, o, "P6", R.TODAY);
    expect(o.documents.map((d) => d.type)).toEqual(["st", "spd", "spd"]);
    expect(o.documents[0].number.value).toBe(2);
    expect(state.numbers.filter((n) => n.status === "void")).toHaveLength(3);
  });

  test("TST-027-2: a file that is not a PDF is refused and nothing is stored", () => {
    const state = createState(), o = order(state, "ST-4BTZN");
    R.issueDocuments(state, o, "P6", R.TODAY);
    expect(codeOf(() => R.attachSigned(state, o, o.documents[0].id, "P6", { name: "a.pdf", size: 10, isPdf: false }))).toBe("UNSUPPORTED_FILE");
    expect(o.documents[0].file).toBe(null);
  });
});

test("the committed prototype page is built from its source", async () => {
  expect(readFileSync(`${root}design/prototype/index.html`, "utf8") === (await buildPrototype())).toBe(true);
});
