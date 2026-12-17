/**
 * The clickable prototype follows docs/ssk/algoritma.md, and its committed
 * page is built from its committed source. Staff judge the flow on this page,
 * so a rule that it gets wrong would be tested as if it were the product.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as R from "../design/prototype/src/rules.js";
import { createState } from "../design/prototype/src/data.js";
import { loadSpec } from "../tools/ssk/lib.ts";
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

describe("organisation in the prototype", () => {
  const org = loadSpec(root).organization;
  const draft = (state, createdBy, unitId, costs = []) => ({ id: "X", code: "X", createdBy, unitId, agendaId: null, title: "Tugas contoh", taskText: "Uraian", basisText: "Dasar", startsOn: "2027-03-10", endsOn: "2027-03-10", members: [{ personId: createdBy, isLead: true }], destinations: [{ place: "Desa Contoh 9", arriveOn: "2027-03-10", leaveOn: "2027-03-10" }], costs, status: "draft", rounds: [], documents: [], events: [] });
  const cost = [{ memberId: null, component: "transport", fund: "CONTOH-A", quantity: "1.00", unitLabel: "kali", unitPrice: "100000.00" }];

  test("kinds, levels and chains are those of organization.yaml", () => {
    for (const [id, kind] of Object.entries(R.KINDS)) expect(kind.parents).toEqual(org.unit_kinds.find((k) => k.id === id).parents);
    const state = createState();
    for (const u of state.units) if (u.parentId) expect(R.KINDS[u.kind].parents).toContain(R.unit(state, u.parentId).kind);
    for (const { org_level, steps } of org.default_policies)
      expect(R.policyFor(state, org_level, R.TODAY).steps.map((s) => [s.roleKey, s.unitSource, s.condition])).toEqual(steps.map((s) => [s.role_key, s.unit_source, s.condition]));
    expect(Object.entries(R.STAKEHOLDER_LEVELS).map(([id, l]) => [id, l.depth, l.schedule, l.summary, l.acknowledge]))
      .toEqual(org.stakeholder_levels.map((l) => [l.id, l.depth, l.sees.includes("schedule"), l.sees.includes("summary"), l.acknowledge]));
  });

  test("TST-040-1: an order from a pustu starts with its own leader and ends with the head of the puskesmas", () => {
    const state = createState(), { steps } = R.previewSteps(state, draft(state, "P10", "PT"));
    expect(steps.map((s) => s.holderId)).toEqual(["J9", "J6", null, "J8"]);
  });

  test("TST-040-2: an order in the name of the puskesmas skips the sub-unit step", () => {
    const state = createState(), { steps } = R.previewSteps(state, draft(state, "P10", "PK", cost));
    expect(steps.map((s) => s.skipReason)).toEqual(["not_subunit", null, null, null]);
  });

  test("TST-040-3: a leader who also holds the next step decides once", () => {
    const state = createState();
    R.assignHolder(state, { unitId: "PT", roleKey: "unit_head", personId: "J6", capacity: "acting_absent", decree: "CONTOH-SPT", from: R.TODAY, to: R.TODAY });
    const { steps } = R.previewSteps(state, draft(state, "P10", "PT"));
    expect([steps[0].skipReason, steps[1].holderId]).toEqual(["same_officer", "J6"]);
  });

  test("the hospital's head of administration decides once, as its financial officer", () => {
    const state = createState(), o = draft(state, "P11", "RSA", cost);
    state.orders.push(o);
    R.submitOrder(state, o, "P11");
    for (const id of ["J11", "J12", "J13"]) R.decide(state, o, id, "approve", "", digest(o));
    expect(o.status).toBe("approved");
  });
});

describe("printed sheets (ALG-009)", () => {
  test("TST-049-1: the letterhead is the institution's, with the Dinas above a UPTD", () => {
    const state = createState();
    expect(R.letterhead(state, "BA")).toMatchObject({ lines: ["Pemerintah Kabupaten Contoh", "Dinas Kesehatan Contoh"], isUptd: false });
    expect(R.letterhead(state, "PT")).toMatchObject({ lines: ["Pemerintah Kabupaten Contoh", "Dinas Kesehatan Contoh", "Puskesmas Contoh 1"], isUptd: true });
  });

  test("an acting officer signs under the office that is replaced, not under their own", () => {
    const state = createState();
    expect(R.signatureTitle(state, "DIN", "acting_absent")).toBe("Plh. Kepala Dinas Kesehatan Contoh");
    expect(R.signatureTitle(state, "RS", "definitive")).toBe("Direktur RSUD Pratama Contoh");
  });

  test("initials list at most three approvers below the signer, the highest first, without skipped steps", () => {
    const state = createState();
    expect(R.initialsOf(state, order(state, "ST-6VJKM"))).toEqual(["Sekretaris dinas", "Kepala bidang", "Verifikator keuangan"]);
    expect(R.initialsOf(state, order(state, "ST-8CWMU"))[0]).toBe("Kepala tata usaha");
  });

  test("TST-050-1: the travel letter has its own signer", () => {
    const [st, spd] = order(createState(), "ST-8CWMU").documents;
    expect([st.signerId, spd.signerId]).toEqual(["J8", "J19"]);
  });

  test("TST-050-2: without that officer nothing is issued and no number is used", () => {
    const state = createState(), o = order(state, "ST-4BTZN"), before = state.numbers.length;
    state.holders.find((h) => h.unitId === "DIN" && h.roleKey === "commitment_officer").revoked = true;
    expect(codeOf(() => R.issueDocuments(state, o, "P6", R.TODAY))).toBe("NO_SPD_ISSUER");
    expect([state.numbers.length, o.status]).toEqual([before, "approved"]);
  });
});

describe("electronic letters (ALG-010, ALG-011)", () => {
  const st = (o) => o.documents[0];

  test("TST-052-1 and TST-054-1: the head of the puskesmas signs with a code, and the letter joins the archive queue", () => {
    const state = createState(), o = order(state, "ST-8CWMU");
    expect([st(o).mode, o.documents[1].mode]).toEqual(["ssk_sign", "paper"]);
    expect(R.toSign(state, "J8")).toEqual([o]);
    R.requestOtp(state, o, st(o).id, "J8");
    R.signDocument(state, o, st(o).id, "J8", R.SIMULATED_OTP);
    expect([st(o).status, o.status]).toEqual(["signed", "signed"]);
    expect(R.archiveQueue(state).map((r) => [r.order.id, r.purpose])).toContainEqual(["ST-8CWMU", "file"]);
  });

  test("TST-054-2: nobody else can ask for a code or sign, and an upload cannot replace the signature", () => {
    const state = createState(), o = order(state, "ST-8CWMU");
    expect(codeOf(() => R.requestOtp(state, o, st(o).id, "J6"))).toBe("NOT_OFFICE_HOLDER");
    expect(codeOf(() => R.signDocument(state, o, st(o).id, "J6", R.SIMULATED_OTP))).toBe("NOT_OFFICE_HOLDER");
    expect(codeOf(() => R.attachSigned(state, o, st(o).id, "P6", { name: "a.pdf", size: 9, isPdf: true }))).toBe("STATE_CONFLICT");
  });

  test("TST-055-1: only an ISSUE certificate may sign", () => {
    for (const certificate of Object.keys(R.CERTIFICATE)) {
      const state = createState(), o = order(state, "ST-8CWMU");
      R.person(state, "J8").certificate = certificate;
      expect(codeOf(() => R.requestOtp(state, o, st(o).id, "J8"))).toBe(certificate === "ISSUE" ? null : "CERTIFICATE_NOT_ACTIVE");
    }
  });

  test("TST-056: the code is kept nowhere, and a wrong one is spent", () => {
    const state = createState(), o = order(state, "ST-8CWMU");
    R.requestOtp(state, o, st(o).id, "J8");
    expect(codeOf(() => R.signDocument(state, o, st(o).id, "J8", "111111"))).toBe("SIGNING_SECRET_REJECTED");
    expect(codeOf(() => R.signDocument(state, o, st(o).id, "J8", R.SIMULATED_OTP))).toBe("STATE_CONFLICT");
    R.requestOtp(state, o, st(o).id, "J8");
    R.signDocument(state, o, st(o).id, "J8", R.SIMULATED_OTP);
    const kept = JSON.stringify(state);
    expect(kept.includes(R.SIMULATED_OTP) || kept.includes("111111")).toBe(false);
  });

  test("TST-058: the public page gives five fields, says when a letter is revoked, and knows nothing unsigned", () => {
    const state = createState(), o = order(state, "ST-8CWMU"), { code } = st(o);
    expect(R.verifyPublic(state, code)).toBe(null);
    R.requestOtp(state, o, st(o).id, "J8");
    R.signDocument(state, o, st(o).id, "J8", R.SIMULATED_OTP);
    const shown = R.verifyPublic(state, code);
    expect(Object.keys(shown)).toEqual(["documentType", "number", "datedOn", "signerTitle", "state"]);
    expect(JSON.stringify(shown)).not.toMatch(/Pegawai|Desa|posyandu/);
    R.revokeDocuments(state, o, "J8", "Tanggal kegiatan berubah");
    expect(R.verifyPublic(state, code).state).toBe("revoked");
    expect(R.verifyPublic(state, "salah")).toBe(null);
  });

  test("TST-059: an unsigned letter can go to paper with the same number; a signed one cannot", () => {
    const state = createState(), o = order(state, "ST-8CWMU"), number = st(o).number.text;
    R.switchToPaper(state, o, st(o).id, "P6", "Layanan tanda tangan terputus.");
    expect([st(o).mode, st(o).number.text]).toEqual(["paper", number]);
    const other = createState(), signed = order(other, "ST-8CWMU");
    R.requestOtp(other, signed, st(signed).id, "J8");
    R.signDocument(other, signed, st(signed).id, "J8", R.SIMULATED_OTP);
    expect(codeOf(() => R.switchToPaper(other, signed, st(signed).id, "P6", "Minta versi kertas saja."))).toBe("STATE_CONFLICT");
  });

  test("TST-060-1: a number from SRIKANDI enters the ledger and leaves our counter alone", () => {
    const state = createState(), o = order(state, "ST-2HNVE"), counters = structuredClone(state.sequences);
    expect(codeOf(() => R.issueDocuments(state, o, "P6", R.TODAY))).toBe("ACCESS_DENIED");
    expect(R.confirmArchive(state, "issue-ST-2HNVE", "P6", "SRIKANDI-CONTOH-7", R.TODAY)).toEqual({});
    expect(state.sequences).toEqual(counters);
    expect([o.status, st(o).number.text, st(o).number.origin]).toEqual(["signed", "SRIKANDI-CONTOH-7", "SRIKANDI"]);
  });

  test("TST-060-2: a number that another letter already has is refused", () => {
    const state = createState(), taken = state.numbers[0].text;
    expect(Object.keys(R.confirmArchive(state, "issue-ST-2HNVE", "P6", taken, R.TODAY))).toEqual(["externalNumber"]);
    expect(order(state, "ST-2HNVE").status).toBe("approved");
  });

  test("a funded order issued in SRIKANDI still gets its travel letters from SSK", () => {
    const state = createState(), o = order(state, "ST-2HNVE");
    o.costs = [{ memberId: "P12", component: "daily_allowance", fund: "CONTOH-A", quantity: "1.00", unitLabel: "hari", unitPrice: "100000.00" }];
    R.confirmArchive(state, "issue-ST-2HNVE", "P6", "SRIKANDI-CONTOH-8", R.TODAY);
    expect(o.documents.map((d) => [d.type, d.mode])).toEqual([["st", "srikandi"], ["spd", "paper"]]);
  });
});

describe("regional access in the prototype (ALG-008)", () => {
  const seen = (state, id) => R.schedulesFor(state, id).map((x) => x.id);

  test("TST-041-1: an agenda nobody shared is invisible at every level", () => {
    const state = createState();
    for (const { id } of state.stakeholders) expect(seen(state, id)).not.toContain("A10");
  });

  test("TST-041-2: sharing without the privacy statement is refused", () => {
    const state = createState(), agenda = R.byId(state.agendas, "A10"), share = { title: "Kunjungan", note: "", place: "Balai desa", targets: ["99.01.01.2001"], confirmed: false };
    expect(Object.keys(R.shareAgenda(state, agenda, "J9", share))).toEqual(["confirmed"]);
    expect(agenda.share).toBe(null);
    expect(Object.keys(R.shareAgenda(state, agenda, "J9", { ...share, confirmed: true, targets: ["99.01"] }))).toEqual(["targets"]);
  });

  test("TST-042 and TST-043: the village, its RW and its RT, and nobody beside them", () => {
    const state = createState();
    expect(seen(state, "M7")).toEqual(["A7", "A8"]);
    expect(seen(state, "M6")).toEqual(["A7", "A8"]);
    expect(seen(state, "M5")).toEqual(["A7", "A8", "A9"]);
    expect(seen(state, "M4")).toEqual(["A7", "A8", "A9", "A11"]);
    expect(codeOf(() => R.acknowledge(state, "A11", "M5"))).toBe("NOT_FOUND");
  });

  test("a region path is compared per segment", () => {
    expect(R.covers("99.01.01.2001.RW001", "99.01.01.2001.RW0010")).toBe(false);
    expect(R.covers("", "99")).toBe(true);
  });

  test("a recipient is not told which other regions were notified", () => {
    const state = createState();
    R.byId(state.agendas, "A8").share.targets.push("99.01.01.2001.RW002.RT005");
    expect(R.schedulesFor(state, "M7").find((x) => x.id === "A8").targets).toEqual(["99.01.01.2001.RW001.RT002"]);
  });

  test("TST-044-1 and TST-044-2: the province counts, the RT has no summary, and a count carries no title", () => {
    const state = createState(), summary = R.summaryFor(state, "M2");
    expect(summary.total).toBe(3);
    expect(summary.byRegion).toEqual([["99.01.01", 3]]);
    expect(JSON.stringify(summary)).not.toContain("jentik");
    expect(seen(state, "M2")).toEqual([]);
    expect(R.summaryFor(state, "M7")).toBe(null);
  });

  test("TST-045-2: a monitoring level cannot acknowledge", () => {
    expect(codeOf(() => R.acknowledge(createState(), "A7", "M3"))).toBe("ACCESS_DENIED");
  });

  test("TST-046-1: an access past its end date opens nothing", () => {
    const state = createState();
    expect(seen(state, "M8")).toEqual([]);
    expect(R.accessBlock(R.stakeholder(state, "M8"))).toContain("berakhir");
  });

  test("TST-047-2: what leaves carries no staff, no cost and no internal title", () => {
    const out = JSON.stringify(R.schedulesFor(createState(), "M4"));
    for (const internal of ["P10", "Bidan", "Pegawai", "Imunisasi dan timbang", "ST-", "Rp"]) expect(out).not.toContain(internal);
    expect(Object.keys(JSON.parse(out)[0]).sort()).toEqual(["acknowledgedAt", "contact", "endsOn", "id", "note", "place", "reason", "startsOn", "status", "targets", "time", "title"]);
  });

  test("TST-048-2: cancelling the agenda withdraws what was shared, with the reason", () => {
    const state = createState();
    R.cancelAgenda(state, R.byId(state.agendas, "A8"), "Cuaca buruk sepanjang hari.");
    expect(R.schedulesFor(state, "M7").find((x) => x.id === "A8")).toMatchObject({ status: "withdrawn", reason: "Cuaca buruk sepanjang hari." });
  });
});

describe("OD-07 wait limit (TST-021-3, TST-021-4)", () => {
  const at = (date, time) => Date.parse(`${date}T${time}:00Z`);
  test("opened Thursday 09:00 with the default limit: not late Monday 08:59, late Monday 09:01", () => {
    expect(R.isLate(at("2027-01-28", "09:00"), at("2027-02-01", "08:59"))).toBe(false);
    expect(R.isLate(at("2027-01-28", "09:00"), at("2027-02-01", "09:00"))).toBe(false);
    expect(R.isLate(at("2027-01-28", "09:00"), at("2027-02-01", "09:01"))).toBe(true);
  });
  test("the weekend does not count: Friday 17:00 with a limit of 1 day", () => {
    expect(R.isLate(at("2027-01-29", "17:00"), at("2027-02-01", "16:59"), 1)).toBe(false);
    expect(R.isLate(at("2027-01-29", "17:00"), at("2027-02-01", "17:01"), 1)).toBe(true);
  });
  test("a custom limit of 3 days, and an empty limit means 2", () => {
    expect(R.isLate(at("2027-01-28", "09:00"), at("2027-02-01", "09:01"), 3)).toBe(false);
    expect(R.isLate(at("2027-01-28", "09:00"), at("2027-02-02", "09:01"), 3)).toBe(true);
    expect(R.isLate(at("2027-01-28", "09:00"), at("2027-02-01", "09:01"), null)).toBe(true);
  });
  test("the seeded data has one late and some fresh open steps, and no step is urgent", () => {
    const state = createState(), late = (code) => R.stepIsLate(state, R.openStep(order(state, code)));
    expect(late("ST-8HDPL")).toBe(true);
    expect(["ST-7K3QF", "ST-2M9XA", "ST-5MWQD", "ST-5XPRA"].map(late)).toEqual([false, false, false, false]);
    expect(JSON.stringify(state.policies)).not.toMatch(/urgent|mendesak/i);
  });
});

test("the committed prototype page is built from its source", async () => {
  expect(readFileSync(`${root}design/prototype/index.html`, "utf8") === (await buildPrototype())).toBe(true);
});
