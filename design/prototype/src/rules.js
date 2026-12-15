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
  finance_verifier: "Verifikator keuangan", final_approver: "Pejabat akhir"
};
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
    const skipped = step.condition === "has_cost" && !hasCost(order);
    const holder = skipped ? undefined : holdersOn(state, unitId, step.roleKey, TODAY).find((h) => !isParty(order, h.personId));
    return { stepNo: index + 1, roleKey: step.roleKey, isFinal: step.isFinal, unitId, state: skipped ? "skipped" : "waiting", holderId: holder?.personId ?? null, capacity: holder?.capacity ?? null };
  });
  return { policy, steps };
}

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
  if (stuck) fail("NO_ELIGIBLE_APPROVER", `Langkah ${stuck.stepNo} (${STEP_ROLES[stuck.roleKey]}) tidak punya pejabat yang boleh memutuskan. Minta admin menetapkan Plh.`);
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

export function issueBlock(state, order, personId) {
  if (order.status !== "approved") return "Surat Tugas belum disetujui pejabat akhir.";
  if (!person(state, personId).roles.includes("operator")) return "Hanya operator surat yang dapat menerbitkan.";
  if (currentRound(order).decisions.some((d) => d.personId === personId)) return "Pemberi keputusan tidak dapat menerbitkan dokumen Surat Tugas ini.";
  return null;
}

export function issueDocuments(state, order, actorId, datedOn) {
  const blocked = issueBlock(state, order, actorId);
  if (blocked) fail("ACCESS_DENIED", blocked);
  const final = currentRound(order).decisions.find((d) => currentRound(order).steps[d.stepNo - 1].isFinal);
  const make = (type, memberId) => {
    const number = takeNumber(state, order.unitId, type);
    return { id: `${order.id}-${type}-${memberId ?? "all"}`, type, memberId, number, datedOn, signerId: final.personId, signerCapacity: final.capacity, templateVersion: state.templates.filter((t) => t.type === type && t.status === "published").at(-1).version, status: "issued", file: null };
  };
  order.documents = [make("st", null), ...(hasCost(order) ? order.members.map((m) => make("spd", m.personId)) : [])];
  order.status = "issued";
  note(state, order, { kind: "issued", actorId, summary: `Diterbitkan dengan nomor ${order.documents[0].number.text}` });
}

export function attachSigned(state, order, documentId, actorId, file) {
  const doc = byId(order.documents, documentId);
  if (doc.status === "revoked") fail("STATE_CONFLICT", "Dokumen sudah dicabut.");
  if (!file.isPdf) fail("UNSUPPORTED_FILE", "Isi berkas bukan PDF. Pindai ulang sebagai PDF.");
  if (file.size > 10 * 1024 * 1024) fail("PAYLOAD_TOO_LARGE", "Berkas melebihi 10 MB. Turunkan resolusi pindaian.");
  doc.file = file;
  doc.status = "signed";
  note(state, order, { kind: "signed", actorId, summary: `Pindaian ${doc.type.toUpperCase()} diunggah` });
  if (doc.type === "st") order.status = "signed";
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
  const own = unit(state, agenda.unitId);
  const roleKey = own.orgLevel === "dinas" ? "unit_head" : "admin_head";
  if (!holdersOn(state, agenda.unitId, roleKey, TODAY).some((h) => h.personId === personId)) return "Hanya pejabat unit ini yang dapat mengonfirmasi.";
  if (agenda.createdBy === personId) return "Anda tidak dapat mengonfirmasi agenda buatan sendiri.";
  return null;
}

export function cancelAgenda(state, agenda, reason) {
  const active = activeOrdersOf(state, agenda);
  if (active.length) fail("AGENDA_HAS_ACTIVE_ORDER", `Agenda masih memiliki Surat Tugas aktif: ${active.map((o) => o.code).join(", ")}.`);
  if (reason.trim().length < 10) fail("VALIDATION_ERROR", "Tulis alasan, paling sedikit 10 karakter.");
  agenda.status = "cancelled";
  agenda.note = reason.trim();
}

// -------------------------------------------------------------- master data

export function assignHolder(state, holder) {
  const errors = {};
  if (!holder.personId) errors.personId = "Pilih pegawai.";
  if (holder.decree.trim().length < 3) errors.decree = "Isi nomor keputusan atau surat perintah.";
  if (!holder.from) errors.from = "Pilih tanggal mulai.";
  if (holder.capacity !== "definitive" && !holder.to) errors.to = "Plt dan Plh wajib memiliki tanggal akhir.";
  else if (holder.to && holder.to < holder.from) errors.to = "Tanggal akhir tidak boleh mendahului tanggal mulai.";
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
