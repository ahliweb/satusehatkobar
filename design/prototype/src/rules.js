/**
 * rules.js — the S1 business rules, for the clickable prototype only.
 *
 * Prototype code: it exists so that staff can test the flow before Gate 9.
 * Product code must not import it. The normative text is docs/ssk/algoritma.md.
 */

export const TODAY = "2027-02-01";
export const ACTIVE = new Set(["draft", "in_review", "returned", "approved", "issued", "signed"]);
/** Orders that occupy their members' dates: submitted at least once and not ended. */
const OCCUPYING = new Set(["in_review", "returned", "approved", "issued", "signed"]);
export const STEP_ROLES = {
  unit_head: "Kepala bidang", secretary: "Sekretaris dinas", admin_head: "Kepala tata usaha",
  finance_verifier: "Verifikator keuangan", final_approver: "Pejabat akhir", commitment_officer: "Pejabat penerbit SPD"
};
export const LEVELS = { dinas: "Dinas", puskesmas: "Puskesmas", rumah_sakit: "Rumah sakit", uptd: "UPTD lain" };
/** Who may stand above whom (docs/ssk/spec/organization.yaml). `head` titles the unit's own leader. */
export const KINDS = {
  dinas: { name: "Dinas", parents: [], head: "Kepala dinas" }, sekretariat: { name: "Sekretariat", parents: ["dinas"], head: "Sekretaris dinas" }, bidang: { name: "Bidang", parents: ["dinas"], head: "Kepala bidang" },
  puskesmas: { name: "UPTD Puskesmas", parents: ["dinas"], head: "Kepala puskesmas" }, pustu: { name: "Puskesmas Pembantu", parents: ["puskesmas"], head: "Penanggung jawab pustu" }, poskesdes: { name: "Pos Kesehatan Desa", parents: ["puskesmas"], head: "Penanggung jawab poskesdes" },
  rumah_sakit: { name: "UPTD Rumah Sakit", parents: ["dinas"], head: "Direktur" }, seksi_rs: { name: "Seksi", parents: ["rumah_sakit"], head: "Kepala seksi" },
  instalasi_farmasi: { name: "UPTD Instalasi Farmasi", parents: ["dinas"], head: "Kepala UPTD" }, laboratorium_kesehatan: { name: "UPTD Laboratorium Kesehatan", parents: ["dinas"], head: "Kepala UPTD" }
};
/** The office as staff call it: a step role, seen from the unit that holds it. */
export function officeName(state, unitId, roleKey) {
  const own = unit(state, unitId);
  if (roleKey === "final_approver" || (roleKey === "unit_head" && own.kind !== "bidang")) return KINDS[own.kind].head;
  if (roleKey === "commitment_officer") return "Pejabat Pembuat Komitmen";
  if (roleKey === "admin_head" && own.orgLevel === "uptd") return "Kepala subbagian tata usaha";
  if (roleKey === "finance_verifier" && own.orgLevel === "rumah_sakit") return "Kepala subbagian tata usaha";
  return STEP_ROLES[roleKey];
}
/** The office as it stands above a signature: "Kepala Dinas Kesehatan Contoh", "Direktur RSUD Pratama Contoh". */
export const signatureTitle = (state, unitId, capacity) => {
  const own = unit(state, unitId);
  return `${capacity === "definitive" ? "" : `${CAPACITIES[capacity]}. `}${own.kind === "rumah_sakit" ? "Direktur" : "Kepala"} ${own.name}`;
};
/** Letterhead lines, regency first, the issuing institution last and bold (Perbup 7/2025, Lampiran I, II.B). */
export const letterhead = (state, unitId) => {
  const top = unit(state, institutionOf(state, unitId)), parent = top.parentId && unit(state, top.parentId);
  return { lines: ["Pemerintah Kabupaten Contoh", ...(parent ? [parent.name] : []), top.name], address: top.address, contact: top.contact, isUptd: Boolean(parent) };
};
const RANK = ["secretary", "admin_head", "unit_head", "finance_verifier"];
/** Officers who initial the sheet: those who approved below the signer, highest first, three at most (Pasal 36). */
export const initialsOf = (state, order) => order.rounds.at(-1).steps.filter((s) => s.state === "approved" && !s.isFinal).sort((a, b) => RANK.indexOf(a.roleKey) - RANK.indexOf(b.roleKey)).slice(0, 3).map((s) => officeName(state, s.unitId, s.roleKey));
export const CAPACITIES = { definitive: "Definitif", acting_vacant: "Plt", acting_absent: "Plh" };

export class RuleError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new RuleError(code, message); };

export const byId = (list, id) => list.find((item) => item.id === id);
export const person = (state, id) => byId(state.people, id);
export const unit = (state, id) => byId(state.units, id);
export const institutionOf = (state, unitId) => unit(state, unitId).institutionId;

/** Exact decimal product in integer cents; binary fractions never touch money. */
export function lineAmount(quantity, unitPrice) {
  const scaled = (text) => BigInt(text.replace(".", ""));
  return (scaled(quantity) * scaled(unitPrice) + 50n) / 100n;
}
export const totalCents = (order) => order.costs.reduce((sum, line) => sum + lineAmount(line.quantity, line.unitPrice), 0n);
export const hasCost = (order) => totalCents(order) > 0n;

/** A short content fingerprint for the prototype. The product uses SHA-256 (ALG-002). */
export function fingerprint(order) {
  const content = JSON.stringify([order.title, order.taskText, order.basisText, order.startsOn, order.endsOn, order.members, order.destinations, order.costs]);
  let a = 0x811c9dc5, b = 0x1000193;
  for (const char of content) {
    a = Math.imul(a ^ char.codePointAt(0), 0x01000193) >>> 0;
    b = Math.imul(b + char.codePointAt(0), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** Holders in office on a day, acting ones first. */
export const holdersOn = (state, unitId, roleKey, day) =>
  state.holders
    .filter((h) => h.unitId === unitId && h.roleKey === roleKey && !h.revoked && h.from <= day && (!h.to || day <= h.to))
    .sort((x, y) => (x.capacity === "definitive") - (y.capacity === "definitive"));

export const policyFor = (state, orgLevel, day) =>
  state.policies
    .filter((p) => p.orgLevel === orgLevel && p.status === "published" && p.effectiveFrom <= day)
    .sort((x, y) => (x.effectiveFrom === y.effectiveFrom ? y.version - x.version : x.effectiveFrom < y.effectiveFrom ? 1 : -1))[0];

const isParty = (order, personId) => order.createdBy === personId || order.members.some((m) => m.personId === personId);

/** The steps an order would pass, with the holder who may decide each one. */
export function previewSteps(state, order) {
  const own = unit(state, order.unitId);
  const policy = policyFor(state, own.orgLevel, TODAY);
  if (!policy) fail("POLICY_NOT_PUBLISHED", "Alur persetujuan untuk tingkat ini belum ditetapkan.");
  const steps = policy.steps.map((step, index) => {
    const unitId = step.unitSource === "own_unit" ? order.unitId : institutionOf(state, order.unitId);
    const skipped = step.condition === "has_cost" && !hasCost(order) ? "no_cost" : step.condition === "from_subunit" && order.unitId === institutionOf(state, order.unitId) ? "not_subunit" : null;
    const holder = skipped ? undefined : holdersOn(state, unitId, step.roleKey, TODAY).find((h) => !isParty(order, h.personId));
    return { stepNo: index + 1, roleKey: step.roleKey, isFinal: step.isFinal, unitId, state: skipped ? "skipped" : "waiting", skipReason: skipped, holderId: holder?.personId ?? null, capacity: holder?.capacity ?? null, maxWaitWorkDays: step.maxWaitWorkDays ?? null };
  });
  // One officer never decides twice: the unit head's step yields to a later step of the same person.
  for (const step of steps) if (step.roleKey === "unit_head" && step.holderId && steps.some((later) => later.stepNo > step.stepNo && later.holderId === step.holderId))
    Object.assign(step, { state: "skipped", skipReason: "same_officer", holderId: null, capacity: null });
  return { policy, steps };
}

/** The officer who answers for a unit: the first step that an order without cost would meet. */
export function unitOfficer(state, unitId) {
  const top = institutionOf(state, unitId);
  const step = policyFor(state, unit(state, unitId).orgLevel, TODAY).steps.find((s) => s.condition !== "has_cost" && (s.condition !== "from_subunit" || unitId !== top));
  return { unitId: step.unitSource === "own_unit" ? unitId : top, roleKey: step.roleKey };
}
export const answersFor = (state, unitId, personId) => { const o = unitOfficer(state, unitId); return holdersOn(state, o.unitId, o.roleKey, TODAY).some((h) => h.personId === personId); };

const overlaps = (a, b) => a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;

/** ALG-005. Two funded orders on the same day block; any other overlap warns. */
export const conflictsOf = (state, order) =>
  state.orders
    .filter((other) => other.id !== order.id && OCCUPYING.has(other.status) && overlaps(order, other))
    .flatMap((other) => other.members.filter((m) => order.members.some((own) => own.personId === m.personId))
      .map((m) => ({ personId: m.personId, other, severity: hasCost(order) && hasCost(other) ? "block" : "warn" })));

export function validateOrder(order) {
  const errors = {};
  if (order.title.trim().length < 3) errors.title = "Isi perihal, paling sedikit 3 karakter.";
  if (order.taskText.trim().length < 3) errors.taskText = "Isi uraian tugas.";
  if (!order.agendaId && order.basisText.trim().length < 3) errors.basisText = "Dasar penugasan wajib diisi bila tanpa agenda.";
  if (!order.startsOn) errors.startsOn = "Pilih tanggal mulai.";
  if (!order.endsOn) errors.endsOn = "Pilih tanggal selesai.";
  else if (order.startsOn && order.endsOn < order.startsOn) errors.endsOn = "Tanggal selesai tidak boleh mendahului tanggal mulai.";
  if (order.members.length === 0) errors.members = "Pilih paling sedikit satu pelaksana.";
  if (order.destinations.length === 0) errors.destinations = "Tambahkan paling sedikit satu tujuan.";
  order.destinations.forEach((d, i) => {
    if (d.place.trim().length < 2) errors[`place-${i}`] = `Isi tempat tujuan ${i + 1}.`;
    if (!d.arriveOn || !d.leaveOn || d.arriveOn < order.startsOn || d.leaveOn > order.endsOn || d.leaveOn < d.arriveOn)
      errors[`arriveOn-${i}`] = `Tanggal tujuan ${i + 1} harus berada di dalam rentang Surat Tugas.`;
  });
  return errors;
}

const note = (state, order, entry) => order.events.push({ at: tick(state), round: order.rounds.length || null, ...entry });
/** Prototype clock: every action happens seven minutes after the one before. */
export function tick(state) { state.minutes += 7; return state.minutes; }

export function submitOrder(state, order, actorId) {
  if (order.createdBy !== actorId) fail("ACCESS_DENIED", "Hanya pembuat yang dapat mengajukan Surat Tugas ini.");
  if (!["draft", "returned"].includes(order.status)) fail("STATE_CONFLICT", "Surat Tugas ini sedang tidak dapat diajukan.");
  if (Object.keys(validateOrder(order)).length) fail("VALIDATION_ERROR", "Masih ada isian yang perlu dilengkapi.");
  const blocked = conflictsOf(state, order).filter((c) => c.severity === "block");
  if (blocked.length) fail("MEMBER_CONFLICT", `${person(state, blocked[0].personId).name} sudah tercantum pada ${blocked[0].other.code} yang juga berbiaya di tanggal yang sama.`);
  const { policy, steps } = previewSteps(state, order);
  const stuck = steps.find((s) => s.state === "waiting" && !s.holderId);
  if (stuck) fail("NO_ELIGIBLE_APPROVER", `Langkah ${stuck.stepNo} (${officeName(state, stuck.unitId, stuck.roleKey)}) tidak punya pejabat yang boleh memutuskan. Minta admin menetapkan Plh.`);
  const round = { no: order.rounds.length + 1, policyVersion: policy.version, digest: fingerprint(order), steps, decisions: [], snapshot: structuredClone({ title: order.title, taskText: order.taskText, startsOn: order.startsOn, endsOn: order.endsOn, members: order.members, destinations: order.destinations, costs: order.costs }) };
  order.rounds.push(round);
  order.status = "in_review";
  note(state, order, { kind: "submitted", actorId, summary: round.no === 1 ? "Diajukan" : `Diajukan ulang, putaran ${round.no}` });
  openNext(state, round);
}

function openNext(state, round) {
  const next = round.steps.find((s) => s.state === "waiting");
  if (next) { next.state = "open"; next.openedAt = state.minutes; }
  return next;
}

/**
 * OD-07: no urgent path; an approval step open longer than its wait limit is marked late.
 * The limit is the step's maxWaitWorkDays, or 2 working days when empty. Working time is
 * the time that falls on Monday to Friday; Saturday and Sunday do not count and national
 * holidays are not known. A step is late when its elapsed working time is strictly greater
 * than limit x 24 hours. Both times are epoch milliseconds read as local wall-clock time.
 */
export const DEFAULT_WAIT_WORK_DAYS = 2;
const DAY_MS = 864e5;
export function workingMs(fromMs, toMs) {
  let total = 0;
  for (let day = Math.floor(fromMs / DAY_MS) * DAY_MS; day < toMs; day += DAY_MS) {
    const weekday = new Date(day).getUTCDay(); // 0 = Sunday, 6 = Saturday
    if (weekday === 0 || weekday === 6) continue;
    total += Math.min(toMs, day + DAY_MS) - Math.max(fromMs, day);
  }
  return total;
}
export const isLate = (openedAt, now, limitWorkDays = DEFAULT_WAIT_WORK_DAYS) => workingMs(openedAt, now) > (limitWorkDays ?? DEFAULT_WAIT_WORK_DAYS) * DAY_MS;
/** Prototype minutes count from 08.00 on TODAY (a Monday); a negative value is earlier. */
const clockMs = (minutes) => Date.parse(`${TODAY}T08:00:00Z`) + minutes * 6e4;
export const stepIsLate = (state, step) => Boolean(step) && step.state === "open" && isLate(clockMs(step.openedAt), clockMs(state.minutes), step.maxWaitWorkDays);

export const currentRound = (order) => order.rounds.at(-1);
export const openStep = (order) => (order.status === "in_review" ? currentRound(order).steps.find((s) => s.state === "open") : undefined);

/** Why this person may not decide the open step, or null when they may. */
export function decisionBlock(state, order, personId) {
  const step = openStep(order);
  if (!step) return "Surat Tugas ini tidak sedang menunggu keputusan.";
  if (!holdersOn(state, step.unitId, step.roleKey, TODAY).some((h) => h.personId === personId)) return "Anda tidak sedang memegang jabatan langkah ini.";
  if (isParty(order, personId)) return "Anda pembuat atau pelaksana Surat Tugas ini, jadi pejabat lain yang harus memutuskan.";
  if (currentRound(order).decisions.some((d) => d.personId === personId)) return "Anda sudah memutuskan langkah lain pada putaran ini.";
  return null;
}

export function decide(state, order, personId, decision, reason, digest) {
  const blocked = decisionBlock(state, order, personId);
  if (blocked) fail("ACCESS_DENIED", blocked);
  const round = currentRound(order);
  if (digest !== round.digest) fail("STALE_ROUND", "Surat Tugas sudah diajukan ulang. Muat ulang sebelum memutuskan.");
  if (decision !== "approve" && reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  const step = openStep(order);
  const holder = holdersOn(state, step.unitId, step.roleKey, TODAY).find((h) => h.personId === personId);
  step.state = { approve: "approved", return: "returned", reject: "rejected" }[decision];
  step.holderId = personId;
  step.capacity = holder.capacity;
  round.decisions.push({ stepNo: step.stepNo, personId, capacity: holder.capacity, decision, reason: reason.trim() });
  note(state, order, { kind: "decision", actorId: personId, roleKey: step.roleKey, capacity: holder.capacity, summary: { approve: "Disetujui", return: "Dikembalikan", reject: "Ditolak" }[decision], reason: reason.trim() || null });
  if (decision === "approve") {
    if (!openNext(state, round)) order.status = "approved";
  } else {
    round.steps.filter((s) => s.state === "waiting").forEach((s) => (s.state = "closed"));
    order.status = decision === "return" ? "returned" : "rejected";
  }
}

export function cancelOrder(state, order, actorId, reason) {
  if (order.createdBy !== actorId) fail("ACCESS_DENIED", "Hanya pembuat yang dapat membatalkan.");
  if (!["draft", "in_review", "returned", "approved"].includes(order.status)) fail("STATE_CONFLICT", "Surat Tugas yang sudah terbit hanya dapat dicabut oleh pejabat akhir.");
  if (reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  order.status = "cancelled";
  note(state, order, { kind: "cancelled", actorId, summary: "Dibatalkan", reason: reason.trim() });
}

/** ALG-004. One counter per unit, type and year; a number is never reused. */
function takeNumber(state, unitId, type) {
  const year = TODAY.slice(0, 4), key = `${unitId}/${type}/${year}`;
  state.sequences[key] = (state.sequences[key] ?? 0) + 1;
  const value = state.sequences[key];
  const entry = { value, type, unitId, year, text: `CONTOH/${type.toUpperCase()}/${String(value).padStart(3, "0")}/${unit(state, unitId).code}/${year}`, status: "issued", voidReason: null };
  state.numbers.push(entry);
  return entry;
}

/** How an institution issues its duty letters (ALG-010): paper, ssk_sign or srikandi. */
export const modeOf = (state, unitId) => state.modes.find((m) => m.unitId === institutionOf(state, unitId) && m.status === "published")?.mode ?? "paper";

export function issueBlock(state, order, personId) {
  if (order.status !== "approved") return "Surat Tugas belum disetujui pejabat akhir.";
  if (modeOf(state, order.unitId) === "srikandi") return "Lembaga ini menerbitkan naskahnya di SRIKANDI. Catat nomornya di Antrean SRIKANDI.";
  if (!person(state, personId).roles.includes("operator")) return "Hanya operator surat yang dapat menerbitkan.";
  if (currentRound(order).decisions.some((d) => d.personId === personId)) return "Pemberi keputusan tidak dapat menerbitkan dokumen Surat Tugas ini.";
  return null;
}

const templateVersion = (state, type) => state.templates.filter((t) => t.type === type && t.status === "published").at(-1).version;
/** Travel letters always come from SSK, on paper, signed by their own officer (ALG-009, OD-18). */
function travelLetters(state, order, datedOn) {
  if (!hasCost(order)) return [];
  const issuer = holdersOn(state, institutionOf(state, order.unitId), "commitment_officer", TODAY)[0];
  if (!issuer) fail("NO_SPD_ISSUER", "Pejabat penerbit SPD belum ditetapkan. Minta admin menetapkannya di Unit dan pejabat.");
  return order.members.map((m) => ({ id: `${order.id}-spd-${m.personId}`, type: "spd", memberId: m.personId, number: takeNumber(state, order.unitId, "spd"), datedOn, signerId: issuer.personId, signerCapacity: issuer.capacity, templateVersion: templateVersion(state, "spd"), status: "issued", file: null, mode: "paper", signature: null, code: null }));
}

export function issueDocuments(state, order, actorId, datedOn) {
  const blocked = issueBlock(state, order, actorId);
  if (blocked) fail("ACCESS_DENIED", blocked);
  const final = currentRound(order).decisions.find((d) => currentRound(order).steps[d.stepNo - 1].isFinal), mode = modeOf(state, order.unitId);
  const travel = travelLetters(state, order, datedOn);
  order.documents = [{ id: `${order.id}-st-all`, type: "st", memberId: null, number: takeNumber(state, order.unitId, "st"), datedOn, signerId: final.personId, signerCapacity: final.capacity, templateVersion: templateVersion(state, "st"), status: "issued", file: null, mode, signature: null, code: `CONTOH${order.code.slice(3)}`.padEnd(22, "x") }, ...travel];
  order.status = "issued";
  note(state, order, { kind: "issued", actorId, summary: `Diterbitkan dengan nomor ${order.documents[0].number.text}` });
}

export function attachSigned(state, order, documentId, actorId, file) {
  const doc = byId(order.documents, documentId);
  if (doc.mode === "ssk_sign") fail("STATE_CONFLICT", "Dokumen ini ditandatangani secara elektronik. Alihkan ke kertas dulu bila perlu.");
  if (doc.status === "revoked") fail("STATE_CONFLICT", "Dokumen sudah dicabut.");
  if (!file.isPdf) fail("UNSUPPORTED_FILE", "Isi berkas bukan PDF. Pindai ulang sebagai PDF.");
  if (file.size > 10 * 1024 * 1024) fail("PAYLOAD_TOO_LARGE", "Berkas melebihi 10 MB. Turunkan resolusi pindaian.");
  doc.file = file;
  doc.status = "signed";
  note(state, order, { kind: "signed", actorId, summary: `Pindaian ${doc.type.toUpperCase()} diunggah` });
  if (doc.type === "st") order.status = "signed";
}

// ------------------------- slice E2: BSrE signature and SRIKANDI (ALG-010/011)

/** States of BSrE's guide. Only ISSUE may sign. */
export const CERTIFICATE = { ISSUE: "Aktif", EXPIRED: "Masa berlaku habis", RENEW: "Sedang diperbarui", WAITING_FOR_VERIFICATION: "Menunggu verifikasi BSrE", NEW: "Belum diaktifkan", NO_CERTIFICATE: "Belum punya sertifikat", NOT_REGISTERED: "Belum terdaftar di BSrE", SUSPEND: "Ditangguhkan", REVOKE: "Dicabut" };
/** The simulated one-time code. The product never shows, stores or logs one: BSrE mails it to the signer. */
export const SIMULATED_OTP = "482913";
const waitsForSignature = (doc) => doc.mode === "ssk_sign" && doc.status === "issued";
export const toSign = (state, personId) => state.orders.filter((o) => o.documents.some((d) => waitsForSignature(d) && !signBlock(state, o, d, personId)));

export function signBlock(state, order, doc, personId) {
  if (!waitsForSignature(doc)) return "Dokumen ini tidak menunggu tanda tangan elektronik.";
  const step = currentRound(order).steps.find((s) => s.isFinal);
  return holdersOn(state, step.unitId, "final_approver", TODAY)[0]?.personId === personId ? null : "Anda bukan penanda tangan dokumen ini.";
}
export function requestOtp(state, order, documentId, personId) {
  const doc = byId(order.documents, documentId), blocked = signBlock(state, order, doc, personId);
  if (blocked) fail("NOT_OFFICE_HOLDER", blocked);
  const certificate = person(state, personId).certificate ?? "NOT_REGISTERED";
  if (certificate !== "ISSUE") fail("CERTIFICATE_NOT_ACTIVE", `Sertifikat elektronik Anda: ${CERTIFICATE[certificate].toLowerCase()}.`);
  doc.signature = { state: "otp_sent" };
}
export function signDocument(state, order, documentId, personId, otp) {
  const doc = byId(order.documents, documentId), blocked = signBlock(state, order, doc, personId);
  if (blocked) fail("NOT_OFFICE_HOLDER", blocked);
  if (doc.signature?.state !== "otp_sent") fail("STATE_CONFLICT", "Minta kode OTP dulu.");
  if (otp.trim() !== SIMULATED_OTP) { doc.signature = null; fail("SIGNING_SECRET_REJECTED", "Kode salah atau sudah tidak berlaku. Minta kode baru."); }
  Object.assign(doc, { status: "signed", signerId: personId, signature: { state: "signed", at: tick(state) } });
  order.status = "signed";
  order.events.push({ at: state.minutes, round: order.rounds.length, kind: "signed", actorId: personId, summary: "Ditandatangani secara elektronik" });
  state.archive.push({ id: `R${state.archive.length + 1}`, orderId: order.id, purpose: "file", number: null });
}
export function switchToPaper(state, order, documentId, actorId, reason) {
  const doc = byId(order.documents, documentId);
  if (!waitsForSignature(doc)) fail("STATE_CONFLICT", "Dokumen sudah ditandatangani secara elektronik.");
  if (!person(state, actorId).roles.includes("operator")) fail("ACCESS_DENIED", "Hanya operator surat yang dapat mengalihkannya.");
  if (reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  Object.assign(doc, { mode: "paper", signature: null });
  order.events.push({ at: tick(state), round: order.rounds.length, kind: "paper", actorId, summary: "Dialihkan ke kertas", reason: reason.trim() });
}

/** Approved orders that SRIKANDI must issue, then signed letters that it must file. */
export const archiveQueue = (state) => [
  ...state.orders.filter((o) => o.status === "approved" && modeOf(state, o.unitId) === "srikandi").map((order) => ({ id: `issue-${order.id}`, order, purpose: "issue" })),
  ...state.archive.filter((r) => !r.number).map((r) => ({ id: r.id, order: byId(state.orders, r.orderId), purpose: "file" }))
];
export function confirmArchive(state, id, actorId, number, datedOn) {
  const row = archiveQueue(state).find((r) => r.id === id), text = number.trim(), errors = {};
  if (!row) fail("STATE_CONFLICT", "Naskah ini sudah tercatat.");
  if (!person(state, actorId).roles.includes("operator")) fail("ACCESS_DENIED", "Hanya operator surat yang dapat mencatat nomor.");
  const taken = state.numbers.find((n) => n.text === text) ?? state.archive.find((r) => r.number === text);
  if (text.length < 3) errors.externalNumber = "Isi nomor dari SRIKANDI.";
  else if (taken) errors.externalNumber = "Nomor ini sudah tercatat untuk naskah lain.";
  if (!datedOn) errors.datedOn = "Pilih tanggal naskah.";
  if (Object.keys(errors).length) return errors;
  if (row.purpose === "file") { state.archive.find((r) => r.id === id).number = text; return {}; }
  const { order } = row, final = currentRound(order).decisions.at(-1), entry = { value: null, type: "st", unitId: order.unitId, year: datedOn.slice(0, 4), text, status: "issued", voidReason: null, origin: "SRIKANDI" };
  const travel = travelLetters(state, order, datedOn);
  state.numbers.push(entry);
  order.documents = [{ id: `${order.id}-st-all`, type: "st", memberId: null, number: entry, datedOn, signerId: final.personId, signerCapacity: final.capacity, templateVersion: 1, status: "signed", file: null, mode: "srikandi", signature: null, code: null }, ...travel];
  order.status = "signed";
  state.archive.push({ id: `R${state.archive.length + 1}`, orderId: order.id, purpose: "issue", number: text });
  order.events.push({ at: tick(state), round: order.rounds.length, kind: "issued", actorId, summary: `Terbit di SRIKANDI dengan nomor ${text}` });
  return {};
}
/** What anyone who holds the code may know. Five fields; a wrong and a missing code look the same. */
export function verifyPublic(state, code) {
  const order = state.orders.find((o) => o.documents.some((d) => d.code === code && d.signature?.state === "signed"));
  if (!order) return null;
  const doc = order.documents.find((d) => d.code === code);
  return { documentType: doc.type, number: doc.number.text, datedOn: doc.datedOn, signerTitle: signatureTitle(state, institutionOf(state, order.unitId), doc.signerCapacity), state: doc.status === "revoked" ? "revoked" : "valid" };
}

export function revokeBlock(state, order, personId) {
  if (!["issued", "signed"].includes(order.status)) return "Hanya dokumen terbit yang dapat dicabut.";
  const step = currentRound(order).steps.find((s) => s.isFinal);
  return holdersOn(state, step.unitId, step.roleKey, TODAY).some((h) => h.personId === personId) ? null : "Hanya pejabat akhir yang dapat mencabut.";
}

export function revokeDocuments(state, order, actorId, reason) {
  const blocked = revokeBlock(state, order, actorId);
  if (blocked) fail("ACCESS_DENIED", blocked);
  if (reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  for (const doc of order.documents) {
    doc.status = "revoked";
    doc.number.status = "void";
    doc.number.voidReason = reason.trim();
  }
  order.status = "revoked";
  note(state, order, { kind: "revoked", actorId, summary: "Dicabut", reason: reason.trim() });
}

// ------------------------------------------------------------------ agenda

export const activeOrdersOf = (state, agenda) => state.orders.filter((o) => o.agendaId === agenda.id && ACTIVE.has(o.status));

export function agendaDecisionBlock(state, agenda, personId) {
  if (agenda.status !== "proposed") return "Agenda ini tidak sedang menunggu konfirmasi.";
  if (!answersFor(state, agenda.unitId, personId)) return "Hanya pejabat unit ini yang dapat mengonfirmasi.";
  if (agenda.createdBy === personId) return "Anda tidak dapat mengonfirmasi agenda buatan sendiri.";
  return null;
}

export function cancelAgenda(state, agenda, reason) {
  const active = activeOrdersOf(state, agenda);
  if (active.length) fail("AGENDA_HAS_ACTIVE_ORDER", `Agenda masih memiliki Surat Tugas aktif: ${active.map((o) => o.code).join(", ")}.`);
  if (reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  agenda.status = "cancelled";
  agenda.note = reason.trim();
  if (agenda.share?.status === "published") Object.assign(agenda.share, { status: "withdrawn", reason: reason.trim() });
}

// ------------------------------------------- slice E1: stakeholders (ALG-008)

/** `sees` and `acknowledge` follow stakeholder_levels in docs/ssk/spec/organization.yaml. */
export const STAKEHOLDER_LEVELS = {
  nasional: { name: "Pusat", depth: 0, schedule: false, summary: true, acknowledge: false }, provinsi: { name: "Provinsi", depth: 1, schedule: false, summary: true, acknowledge: false },
  kabupaten: { name: "Kabupaten", depth: 2, schedule: true, summary: true, acknowledge: false }, kecamatan: { name: "Kecamatan", depth: 3, schedule: true, summary: true, acknowledge: true },
  desa: { name: "Desa atau kelurahan", depth: 4, schedule: true, summary: true, acknowledge: true }, rw: { name: "RW", depth: 5, schedule: true, summary: false, acknowledge: true }, rt: { name: "RT", depth: 6, schedule: true, summary: false, acknowledge: true }
};
export const stakeholder = (state, id) => byId(state.stakeholders, id);
/** True when region path `a` is `b` or stands above it. Compared per segment, so RT001 never covers RT0010. */
export const covers = (a, b) => a === "" || a === b || b.startsWith(`${a}.`);
const related = (a, b) => covers(a, b) || covers(b, a);
export const accessBlock = (s, day = TODAY) => s.revoked || s.to < day ? "Akses Anda sudah berakhir. Hubungi admin dinas kesehatan." : s.from > day ? "Akses Anda belum mulai berlaku." : null;

export function schedulesFor(state, stakeholderId) {
  const s = stakeholder(state, stakeholderId);
  if (accessBlock(s) || !STAKEHOLDER_LEVELS[s.level].schedule) return [];
  return state.agendas.filter((a) => a.share && a.share.targets.some((t) => related(s.path, t)) && (a.share.status === "published" || a.endsOn >= TODAY))
    .map((a) => ({ id: a.id, title: a.share.title, note: a.share.note, place: a.share.place, startsOn: a.startsOn, endsOn: a.endsOn, time: a.time, contact: unit(state, institutionOf(state, a.unitId)).name, targets: a.share.targets.filter((t) => related(s.path, t)), status: a.share.status, reason: a.share.reason, acknowledgedAt: a.share.acks.find((k) => k.stakeholderId === stakeholderId)?.at ?? null }))
    .sort((x, y) => (x.startsOn < y.startsOn ? -1 : 1));
}

/** Counts only: no title and no place leaves through here. */
export function summaryFor(state, stakeholderId) {
  const s = stakeholder(state, stakeholderId);
  if (accessBlock(s) || !STAKEHOLDER_LEVELS[s.level].summary) return null;
  const shared = state.agendas.filter((a) => a.share?.status === "published" && a.share.targets.some((t) => related(s.path, t)));
  const depth = s.level === "kecamatan" || s.level === "desa" ? 4 : 3, count = (keys) => Object.entries(keys.reduce((all, k) => ({ ...all, [k]: (all[k] ?? 0) + 1 }), {}));
  const cut = (t) => t.split(".").slice(0, depth).join(".");
  return { total: shared.length, byUnit: count(shared.map((a) => unit(state, institutionOf(state, a.unitId)).name)), byRegion: count(shared.flatMap((a) => [...new Set(a.share.targets.filter((t) => related(s.path, t)).map(cut))])) };
}

export const shareBlock = (state, agenda, personId) => agenda.status !== "confirmed" ? "Hanya agenda yang dikonfirmasi yang dapat dibagikan." : !answersFor(state, agenda.unitId, personId) ? "Hanya pejabat unit ini yang dapat membagikan." : agenda.share?.status === "published" ? "Agenda ini sudah dibagikan." : null;
/** A puskesmas and its sub-units share inside their service area; others inside the whole regency. */
export function shareRegions(state, unitId) {
  const areas = unit(state, institutionOf(state, unitId)).areas;
  return areas ? state.regions.filter((r) => areas.some((a) => covers(a, r.path))) : state.regions.filter((r) => r.path.split(".").length >= 2);
}
/** Who would see a share, by level; the sharer reads this before publishing. */
export const audienceOf = (state, targets) => state.stakeholders.filter((s) => !accessBlock(s) && STAKEHOLDER_LEVELS[s.level].schedule && targets.some((t) => related(s.path, t)));

export function shareAgenda(state, agenda, personId, { title, note, place, targets, confirmed }) {
  const blocked = shareBlock(state, agenda, personId);
  if (blocked) fail("ACCESS_DENIED", blocked);
  const errors = {};
  if (title.trim().length < 3) errors.shareTitle = "Isi judul untuk warga, paling sedikit 3 karakter.";
  if (place.trim().length < 2) errors.sharePlace = "Isi tempat yang boleh diketahui warga.";
  if (!targets.length) errors.targets = "Pilih paling sedikit satu wilayah.";
  else if (!targets.every((t) => shareRegions(state, agenda.unitId).some((r) => r.path === t))) errors.targets = "Ada wilayah di luar wilayah kerja lembaga Anda.";
  if (!confirmed) errors.confirmed = "Pastikan ringkasan tidak mengungkap kondisi kesehatan warga.";
  if (Object.keys(errors).length) return errors;
  agenda.share = { title: title.trim(), note: note.trim(), place: place.trim(), targets, status: "published", reason: null, acks: [] };
  return {};
}
export function withdrawShare(state, agenda, personId, reason) {
  if (!answersFor(state, agenda.unitId, personId)) fail("ACCESS_DENIED", "Hanya pejabat unit ini yang dapat menarik jadwal.");
  if (agenda.share?.status !== "published") fail("STATE_CONFLICT", "Jadwal ini sudah ditarik.");
  if (reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  Object.assign(agenda.share, { status: "withdrawn", reason: reason.trim() });
}
export function acknowledge(state, agendaId, stakeholderId) {
  const item = schedulesFor(state, stakeholderId).find((x) => x.id === agendaId);
  if (!item) fail("NOT_FOUND", "Jadwal tidak ditemukan.");
  if (!STAKEHOLDER_LEVELS[stakeholder(state, stakeholderId).level].acknowledge) fail("ACCESS_DENIED", "Jenjang akun Anda hanya memantau.");
  if (item.status !== "published") fail("STATE_CONFLICT", "Jadwal ini sudah ditarik.");
  if (!item.acknowledgedAt) byId(state.agendas, agendaId).share.acks.push({ stakeholderId, at: tick(state) });
}

export function assignStakeholder(state, f) {
  const errors = {}, region = state.regions.find((r) => r.path === f.path);
  if (f.name.trim().length < 3) errors.name = "Isi nama pemegang akun.";
  if (f.position.trim().length < 2) errors.position = "Isi jabatannya.";
  if (!STAKEHOLDER_LEVELS[f.level]) errors.level = "Pilih jenjang.";
  else if (f.level !== "nasional" && (!region || region.level !== f.level)) errors.path = `Pilih wilayah pada jenjang ${STAKEHOLDER_LEVELS[f.level].name}.`;
  if (f.decree.trim().length < 3) errors.decree = "Isi nomor surat penunjukan atau permohonan.";
  if (!f.to) errors.to = "Tanggal akhir wajib diisi.";
  else if (f.to < f.from) errors.to = "Tanggal akhir tidak boleh mendahului tanggal mulai.";
  if (Object.keys(errors).length) return errors;
  state.stakeholders.push({ id: `M${state.stakeholders.length + 1}`, name: f.name.trim(), position: f.position.trim(), level: f.level, path: f.level === "nasional" ? "" : f.path, decree: f.decree.trim(), from: f.from, to: f.to, revoked: false });
  return {};
}

// -------------------------------------------------------------- master data

/** Field errors of a holder form, before anything is stored. */
export function holderErrors(holder) {
  const errors = {};
  if (!holder.personId) errors.personId = "Pilih pegawai.";
  if (holder.decree.trim().length < 3) errors.decree = "Isi nomor keputusan atau surat perintah.";
  if (!holder.from) errors.from = "Pilih tanggal mulai.";
  if (holder.capacity !== "definitive" && !holder.to) errors.to = "Plt dan Plh wajib memiliki tanggal akhir.";
  else if (holder.to && holder.to < holder.from) errors.to = "Tanggal akhir tidak boleh mendahului tanggal mulai.";
  return errors;
}

export function assignHolder(state, holder) {
  const errors = holderErrors(holder);
  if (Object.keys(errors).length) return errors;
  const clash = holder.capacity === "definitive" && state.holders.some((h) => h.unitId === holder.unitId && h.roleKey === holder.roleKey && h.capacity === "definitive" && !h.revoked && (!h.to || h.to >= holder.from) && (!holder.to || h.from <= holder.to));
  if (clash) return { capacity: "Sudah ada pejabat definitif pada masa itu. Akhiri dulu masa jabatannya." };
  state.holders.push({ ...holder, id: `H${state.holders.length + 1}`, revoked: false });
  return {};
}

export function publishPolicy(policy, actorId) {
  if (policy.status !== "draft") fail("STATE_CONFLICT", "Versi ini bukan draf.");
  if (policy.createdBy === actorId) fail("SELF_DECISION", "Penyusun draf tidak dapat menerbitkannya. Minta admin lain.");
  const finals = policy.steps.filter((s) => s.isFinal);
  const last = policy.steps.at(-1);
  if (finals.length !== 1 || !last.isFinal || last.condition !== "always") fail("FINAL_STEP_INVALID", "Langkah pejabat akhir harus ada, paling akhir, dan tanpa syarat.");
  policy.status = "published";
}

// ------------------------------------------------------------ guest book
/** Guest book (buku tamu). Prototype rules only; the product's rules are not decided yet. */
export const VISIT_KINDS = ["Koordinasi atau rapat", "Layanan administrasi", "Antar surat atau barang", "Kunjungan kerja atau monitoring", "Konsultasi", "Lainnya"];
export const ID_TYPES = ["KTP", "Kartu pegawai", "Lainnya", "Tidak ada"];
/** Simulation value: the product's limit is not decided. */
export const GUEST_MAX_TRIES = 5;
const SPARE_TOKENS = ["m2c9d6", "s8f4g3", "t5h7j1", "v3n6b8", "x9k2q4", "y7w5e2"];
const PHONE = /^(08\d{8,11}|\+628\d{8,11})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Guest-book clock, separate from the approval clock: it starts at 09.00 and moves seven minutes per record. */
export const deskClock = (state) => { const t = 8 * 60 + state.desk.minutes; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}.${String(t % 60).padStart(2, "0")}`; };
const deskTick = (state) => { state.desk.minutes += 7; return deskClock(state); };
export const normalizePhone = (text) => String(text ?? "").replace(/[\s-]/g, "");
export const validPhone = (text) => PHONE.test(normalizePhone(text));
/** 0899****0001: the first four and last four characters only. */
export const maskPhone = (phone) => phone.length > 8 ? `${phone.slice(0, 4)}****${phone.slice(-4)}` : "****";
export const formatPhone = (phone) => phone.startsWith("08") ? phone.replace(/(\d{4})(?=\d)/g, "$1-") : phone;
export const pointOf = (state, id) => byId(state.points, id);
export const pointByToken = (state, token) => state.points.find((p) => p.token === token);
/** The point's own unit and every unit below it. */
export function visitUnits(state, point) {
  const below = (id) => { for (let u = unit(state, id); u; u = unit(state, u.parentId)) if (u.id === point.unitId) return true; return false; };
  return state.units.filter((u) => below(u.id));
}
const minutesOf = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
/** Why the QR form is closed right now, or null. */
export function guestBlock(state, point) {
  if (!point.active || !point.qrOn) return "Pengisian mandiri sedang ditutup. Silakan menemui petugas.";
  const now = 8 * 60 + state.desk.minutes;
  if (point.hoursFrom && point.hoursTo && (now < minutesOf(point.hoursFrom) || now > minutesOf(point.hoursTo))) return "Pengisian mandiri sedang ditutup. Silakan menemui petugas.";
  return null;
}
/** FNV-1a, enough for a prototype that must not keep the phrase itself. The product stores argon2id (ALG-012). */
export const digestPhrase = (text) => { let h = 0x811c9dc5; for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };

/** Checks the point password. Five wrong tries lock the point's QR form until the prototype is reset. */
export function checkGuestPassword(state, point, text) {
  const tries = state.guestTries[point.id] ?? { n: 0, locked: false };
  if (tries.locked) return { ok: false, locked: true, left: 0 };
  if (point.passwordDigest && digestPhrase(text) === point.passwordDigest) { state.guestTries[point.id] = { n: 0, locked: false }; return { ok: true }; }
  tries.n += 1; tries.locked = tries.n >= GUEST_MAX_TRIES; state.guestTries[point.id] = tries;
  return { ok: false, locked: tries.locked, left: Math.max(0, GUEST_MAX_TRIES - tries.n) };
}
export const guestLocked = (state, point) => Boolean(state.guestTries[point.id]?.locked);

/** The guest photo is required on both channels (owner decision of 17 December 2026): no photo, no record. `photo` is the capture state: { taken, cameraError }. */
export function photoError(photo, staff) {
  if (photo?.taken) return null;
  if (photo?.cameraError) return staff
    ? "Kamera tidak dapat dipakai, jadi tamu belum dapat dicatat. Foto wajib. Periksa izin kamera di peramban, atau pakai perangkat lain yang berkamera."
    : "Kamera tidak dapat dipakai atau izinnya ditolak. Foto wajib, jadi Anda tidak dapat mengisi buku tamu dari ponsel ini. Silakan menemui petugas.";
  return staff ? "Ambil foto tamu. Foto wajib untuk setiap kunjungan." : "Ambil foto diri Anda. Foto wajib untuk mengisi buku tamu.";
}

/** Field errors for one visit. `staff` adds the arrival time and the "signed by staff" alternative. */
export function validateVisit(state, point, f, { staff = false, strokes = [], photo = null } = {}) {
  const errors = {};
  if (staff && !TIME.test(f.arrivedAt ?? "")) errors.arrivedAt = "Isi waktu datang, misalnya 09:15.";
  if ((f.name ?? "").trim().length < 3) errors.name = "Isi nama tamu, paling sedikit 3 karakter.";
  if ((f.org ?? "").trim().length < 2) errors.org = "Isi instansi atau asal tamu.";
  if (!validPhone(f.phone)) errors.phone = "Isi nomor HP/WA yang benar, dimulai 08 atau +628.";
  if (!VISIT_KINDS.includes(f.kind)) errors.kind = "Pilih jenis keperluan.";
  if ((f.purpose ?? "").trim().length < 3) errors.purpose = "Isi keperluan atau kegiatan.";
  if (!visitUnits(state, point).some((u) => u.id === f.unitId)) errors.unitId = "Pilih unit yang dikunjungi.";
  if (!f.hostId && (f.hostText ?? "").trim().length < 2) errors[f.hostId === undefined ? "hostText" : "hostId"] = "Pilih pegawai yang dituju, atau tulis namanya. Tulis \"Belum tahu\" bila tidak tahu.";
  if (point.askHeadcount && !(Number(f.headcount) >= 1 && Number(f.headcount) <= 99 && Number.isInteger(Number(f.headcount)))) errors.headcount = "Isi jumlah orang, antara 1 dan 99.";
  if (point.askIdType && !ID_TYPES.includes(f.idType)) errors.idType = "Pilih jenis identitas yang diperlihatkan.";
  const photoProblem = photoError(photo, staff);
  if (photoProblem) errors.photo = photoProblem;
  if (point.signatureRequired && !strokes.length && !(staff && f.delegated)) errors.signature = staff ? "Minta tamu menggambar tanda tangan, atau centang tanda tangan diwakili petugas." : "Gambar tanda tangan Anda di kotak yang tersedia.";
  if (!f.consent) errors.consent = "Centang persetujuan privasi untuk melanjutkan.";
  return errors;
}

/** Writes one visit. The number is the point's daily sequence. */
export function recordVisit(state, point, f, { channel, actor, strokes = [], signatureData = null, delegated = false, photo = null }) {
  // No photo, no record, and no daily number is used.
  if (!photo?.taken) fail("PHOTO_REQUIRED", "Foto tamu wajib; tanpa foto catatan tidak disimpan.");
  const date = TODAY, key = `${point.id}/${date}`;
  state.visitSeq[key] = (state.visitSeq[key] ?? 0) + 1;
  const now = deskTick(state);
  const visit = {
    id: `V${state.visits.length + 1}`, pointId: point.id, no: state.visitSeq[key], date, arrivedAt: f.arrivedAt ? f.arrivedAt.replace(":", ".") : now,
    name: f.name.trim(), org: f.org.trim(), position: (f.position ?? "").trim(), phone: normalizePhone(f.phone), purpose: f.purpose.trim(), kind: f.kind,
    unitId: f.unitId, hostId: f.hostId || null, hostText: f.hostId ? "" : f.hostText.trim(), leftAt: null,
    headcount: point.askHeadcount ? Number(f.headcount) : null, idType: point.askIdType ? f.idType : null,
    strokes, signature: signatureData, delegated: Boolean(delegated && !strokes.length), consent: true, channel, status: "onsite", reason: null,
    photo: { by: channel === "qr" ? "guest" : "staff", deleted: false },
    history: [{ at: now, who: actor, summary: channel === "qr" ? "Diisi sendiri lewat QR" : "Dicatat petugas" }]
  };
  state.visits.push(visit);
  return visit;
}
/** Opening a photo is recorded in the audit trail, like opening a phone number. The prototype keeps the record in memory only. */
export function openPhoto(state, visit, actor) {
  if (visit.photo?.deleted) fail("STATE_CONFLICT", "Foto ini sudah dihapus sesuai masa simpan.");
  state.photoViews.push({ visitId: visit.id, who: actor, at: deskClock(state) });
}
export function checkOut(state, visit, actor) {
  if (visit.status !== "onsite") fail("STATE_CONFLICT", "Hanya tamu yang masih di lokasi yang dapat dicatat pulang.");
  visit.leftAt = deskTick(state); visit.status = "done";
  visit.history.push({ at: visit.leftAt, who: actor, summary: "Waktu pulang dicatat" });
}
export function cancelVisit(state, visit, actor, reason) {
  if (visit.status === "cancelled") fail("STATE_CONFLICT", "Kunjungan ini sudah dibatalkan.");
  if ((reason ?? "").trim().length < 10) fail("REASON_REQUIRED", "Tulis alasan, paling sedikit 10 karakter.");
  visit.status = "cancelled"; visit.reason = reason.trim();
  visit.history.push({ at: deskTick(state), who: actor, summary: "Dibatalkan", reason: reason.trim() });
}
const CORRECTABLE = { name: "nama", org: "instansi", position: "jabatan", phone: "nomor HP/WA", purpose: "keperluan", leftAt: "waktu pulang" };
export function correctionErrors(f) {
  const errors = {};
  if ((f.name ?? "").trim().length < 3) errors.name = "Isi nama tamu, paling sedikit 3 karakter.";
  if ((f.org ?? "").trim().length < 2) errors.org = "Isi instansi atau asal tamu.";
  if (!validPhone(f.phone)) errors.phone = "Isi nomor HP/WA yang benar, dimulai 08 atau +628.";
  if ((f.purpose ?? "").trim().length < 3) errors.purpose = "Isi keperluan atau kegiatan.";
  if (f.leftAt && !TIME.test(f.leftAt)) errors.leftAt = "Isi waktu pulang, misalnya 15:30.";
  if ((f.reason ?? "").trim().length < 10) errors.reason = "Tulis alasan koreksi, paling sedikit 10 karakter.";
  return errors;
}
/** Applies a correction and names every changed field in the history; the old values are not kept. */
export function correctVisit(state, visit, actor, f) {
  if (visit.status === "cancelled") fail("STATE_CONFLICT", "Kunjungan yang dibatalkan tidak dapat dikoreksi.");
  const next = { name: f.name.trim(), org: f.org.trim(), position: (f.position ?? "").trim(), phone: normalizePhone(f.phone), purpose: f.purpose.trim(), leftAt: f.leftAt ? f.leftAt.replace(":", ".") : null };
  const changed = Object.keys(CORRECTABLE).filter((k) => (visit[k] ?? "") !== (next[k] ?? ""));
  if (!changed.length) fail("NO_CHANGE", "Tidak ada yang berubah.");
  Object.assign(visit, next);
  if (next.leftAt && visit.status !== "done") visit.status = "done";
  if (!next.leftAt && visit.status === "done") visit.status = "unrecorded";
  visit.history.push({ at: deskTick(state), who: actor, summary: `Dikoreksi: ${changed.map((k) => CORRECTABLE[k]).join(", ")}`, reason: f.reason.trim() });
}

export function pointErrors(state, f, point) {
  const errors = {};
  if ((f.name ?? "").trim().length < 3) errors.name = "Isi nama titik, paling sedikit 3 karakter.";
  if (!unit(state, f.unitId)) errors.unitId = "Pilih unit pemilik titik.";
  if ((f.location ?? "").trim().length < 2) errors.location = "Isi lokasi titik.";
  if (Boolean(f.hoursFrom) !== Boolean(f.hoursTo)) errors.hoursFrom = "Isi kedua jam, atau kosongkan keduanya.";
  else if (f.hoursFrom && (!TIME.test(f.hoursFrom) || !TIME.test(f.hoursTo))) errors.hoursFrom = "Isi jam dengan benar, misalnya 07:30.";
  else if (f.hoursFrom && f.hoursFrom >= f.hoursTo) errors.hoursTo = "Jam selesai harus setelah jam mulai.";
  if (f.passwordOn && !point?.passwordDigest && !f.newPassword) errors.newPassword = "Atur kata sandi sebelum mengaktifkannya.";
  if (f.newPassword && f.newPassword.length < 8) errors.newPassword = "Kata sandi paling sedikit 8 karakter.";
  return errors;
}
const nextToken = (state) => { const n = state.tokenCounter++; return SPARE_TOKENS[n % SPARE_TOKENS.length] + (n >= SPARE_TOKENS.length ? String(n) : ""); };
/** Saves a point. The password is write-only: it is stored, never shown again. Turning it off forgets it. */
export function savePoint(state, point, f) {
  const target = point ?? { id: `TT${state.points.length + 1}`, token: nextToken(state), qrVersion: 1, passwordDigest: null, passwordSetAt: null };
  Object.assign(target, {
    name: f.name.trim(), unitId: f.unitId, location: f.location.trim(), active: Boolean(f.active), qrOn: Boolean(f.qrOn), passwordOn: Boolean(f.passwordOn),
    signatureRequired: Boolean(f.signatureRequired), askIdType: Boolean(f.askIdType), askHeadcount: Boolean(f.askHeadcount), notifyHost: Boolean(f.notifyHost), hoursFrom: f.hoursFrom || "", hoursTo: f.hoursTo || ""
  });
  if (f.passwordOn && f.newPassword) { target.passwordDigest = digestPhrase(f.newPassword); target.passwordSetAt = TODAY; }
  if (!f.passwordOn) { target.passwordDigest = null; target.passwordSetAt = null; }
  if (!point) state.points.push(target);
  return target;
}
/** The old QR stops working at once: the token changes, so the old address no longer finds the point. */
export function rotateQr(state, point, reason) {
  if ((reason ?? "").trim().length < 10) fail("REASON_REQUIRED", "Tulis alasan, paling sedikit 10 karakter.");
  point.qrVersion += 1; point.token = nextToken(state); state.guestTries[point.id] = { n: 0, locked: false };
}

/** Counts for the recap: per day, per point and unit, and per kind of errand. Cancelled visits are left out. */
export function tally(state, visits) {
  const live = visits.filter((v) => v.status !== "cancelled"), count = (key) => { const m = new Map(); for (const v of live) m.set(key(v), (m.get(key(v)) ?? 0) + 1); return [...m.entries()]; };
  return {
    total: live.length, cancelled: visits.length - live.length,
    byDay: count((v) => v.date).sort(([a], [b]) => (a < b ? 1 : -1)),
    byPoint: count((v) => `${pointOf(state, v.pointId).name} (${unit(state, v.unitId).name})`).sort(),
    byKind: VISIT_KINDS.map((k) => [k, live.filter((v) => v.kind === k).length])
  };
}
