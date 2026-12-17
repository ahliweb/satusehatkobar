/** app.js — screens UI-01 to UI-19 of the clickable prototype, and the guest book. Prototype code; see rules.js. */
import * as R from "./rules.js";
import { createState } from "./data.js";
import { qrMatrix, qrSvg } from "./qr.js";

// ------------------------------------------------------------------ helpers
class Html { constructor(text) { this.text = text; } toString() { return this.text; } }
const escapeText = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const flat = (value) => value instanceof Html ? value.text : Array.isArray(value) ? value.map(flat).join("") : value === null || value === undefined || value === false ? "" : escapeText(value);
const h = (strings, ...values) => new Html(strings.reduce((out, s, i) => out + s + (i < values.length ? flat(values[i]) : ""), ""));

/**
 * Replace the children of `target`. `h` escapes every value; this parses the
 * result inertly and drops scripts and inline handlers as a second barrier.
 * The page's own CSP (build-prototype.ts) is the third.
 */
function mount(target, html) {
  const parsed = new DOMParser().parseFromString(html.text, "text/html");
  for (const node of parsed.querySelectorAll("script, iframe, object, embed")) node.remove();
  for (const node of parsed.body.querySelectorAll("*")) for (const { name } of [...node.attributes]) if (name.startsWith("on")) node.removeAttribute(name);
  target.replaceChildren(...parsed.body.childNodes);
}

const ICONS = {
  home: "M3 11 12 4l9 7v9h-6v-6H9v6H3z", calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", doc: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  inbox: "M4 13 6 5h12l2 8v6H4zM4 13h5l1 2h4l1-2h5", print: "M7 9V4h10v5M7 17H4v-8h16v8h-3M7 14h10v6H7z", users: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .7 3 2.600 3 6",
  flow: "M5 5h5v5H5zM14 14h5v5h-5zM10 7h4a2 2 0 0 1 2 2v5", template: "M4 4h16v16H4zM4 9h16M9 9v11", check: "M5 12l5 5 9-10", back: "M9 7 4 12l5 5M4 12h10a5 5 0 0 1 5 5v1",
  x: "M6 6l12 12M18 6 6 18", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4l3 2", edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", skip: "M5 6l7 6-7 6zM16 6v12", alert: "M12 4 3 20h18zM12 10v4M12 17v.5",
  plus: "M12 5v14M5 12h14", search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12M20 20l-4.500-4.500", menu: "M4 7h16M4 12h16M4 17h16", arrow: "M5 12h14M13 6l6 6-6 6", send: "M4 12 20 4l-5 16-4-6zM11 14l9-10", globe: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400", upload: "M12 16V5M7 10l5-5 5 5M4 19h16", trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13", book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11", qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2h-2z"
};
const icon = (name) => new Html(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`);

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const formatDate = (iso, year = true) => { if (!iso) return "-"; const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ""}`; };
const formatRange = (a, b) => a === b ? formatDate(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} sampai ${formatDate(b)}` : `${formatDate(a)} sampai ${formatDate(b)}`;
const dayCount = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const formatClock = (minutes) => { const t = 8 * 60 + minutes, shift = Math.floor(t / 1440), m = t - shift * 1440, day = new Date(Date.parse(R.TODAY) + shift * 864e5).toISOString().slice(0, 10); return `${formatDate(day, false)} ${String(Math.floor(m / 60)).padStart(2, "0")}.${String(m % 60).padStart(2, "0")} WIB`; };
const formatMoney = (cents) => `Rp ${String(cents / 100n).replace(/\B(?=(\d{3})+$)/g, ".")},${String(cents % 100n).padStart(2, "0")}`;
const maskNip = (nip) => `•••• ${nip.slice(-4)}`;

const ORDER_STATUS = {
  draft: ["Draf", "edit", "neutral"], in_review: ["Ditinjau", "clock", "info"], returned: ["Perlu diperbaiki", "back", "warning"], approved: ["Disetujui", "check", "success"],
  issued: ["Terbit", "doc", "success"], signed: ["Ditandatangani", "check", "success"], rejected: ["Ditolak", "x", "danger"], cancelled: ["Dibatalkan", "x", "neutral"], revoked: ["Dicabut", "x", "danger"]
};
const AGENDA_STATUS = { draft: ["Draf", "edit", "neutral"], proposed: ["Menunggu konfirmasi", "clock", "info"], confirmed: ["Dikonfirmasi", "check", "success"], cancelled: ["Dibatalkan", "x", "neutral"] };
const STEP_STATE = { approved: ["Disetujui", "check", "success"], open: ["Menunggu keputusan", "clock", "info"], waiting: ["Belum giliran", "clock", "neutral"], skipped: ["Dilewati", "skip", "neutral"], returned: ["Dikembalikan", "back", "warning"], rejected: ["Ditolak", "x", "danger"], closed: ["Tidak dilanjutkan", "x", "neutral"] };
const COMPONENTS = { daily_allowance: "Uang harian", transport: "Transportasi", lodging: "Penginapan", representation: "Representasi", other: "Lainnya" };
const SKIP_REASON = { no_cost: "tidak berbiaya", not_subunit: "dibuat atas nama lembaga", same_officer: "pejabatnya sama dengan langkah berikutnya" };
const badge = ([label, name, tone]) => h`<span class="badge ${tone}">${icon(name)}${label}</span>`;
const LATE = ["Terlambat", "alert", "warning"];
const lateBadge = (order) => (R.stepIsLate(state, R.openStep(order)) ? h` ${badge(LATE)}` : "");

// -------------------------------------------------------------------- state
let state = createState();
const ui = { me: "P1", view: "normal", theme: "light", query: {}, agendaTab: "list", step: 1, errors: {}, staffQuery: "", menu: false, showCosts: false, sign: [], photo: {}, photoOpen: {}, desk: { point: "", status: "", recap: "" }, guest: {} };
const PERSONAS = [
  ["Dinas", [["P1", "Pegawai pemohon"], ["J1", "Kepala bidang"], ["J2", "Sekretaris"], ["J3", "Keuangan"], ["J4", "Kepala dinas"], ["P6", "Operator surat"], ["T1", "Petugas tamu dinas"], ["P7", "Admin organisasi"], ["P8", "Auditor"]]],
  ["Puskesmas", [["P10", "Bidan pustu"], ["J9", "Penanggung jawab pustu"], ["J6", "Kepala tata usaha"], ["J8", "Kepala puskesmas"], ["T2", "Petugas tamu puskesmas"]]],
  ["UPTD lain", [["P11", "Pelaksana seksi RS"], ["J12", "Kepala TU rumah sakit"], ["P12", "Pelaksana farmasi"], ["J15", "Kepala UPTD farmasi"]]],
  ["Mitra wilayah", [["M1", "Pusat"], ["M2", "Provinsi"], ["M3", "Kabupaten"], ["M4", "Camat"], ["M5", "Kepala desa"], ["M6", "Ketua RW"], ["M7", "Ketua RT"], ["M8", "Ketua RT, masa habis"]]]
];
const partner = () => R.stakeholder(state, ui.me);
const me = () => R.person(state, ui.me) ?? { ...partner(), unitId: null, roles: ["mitra"] };
const office = (held) => R.officeName(state, held.unitId, held.roleKey);
/** A timeline entry names its step through the round that it belongs to. */
const officeOf = (order, entry) => office(order.rounds[entry.round - 1].steps.find((s) => s.roleKey === entry.roleKey));
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const regionName = (path) => { const at = (p) => state.regions.find((r) => r.path === p)?.name; const parts = path.split("."); return path === "" ? "Seluruh Indonesia" : parts.length > 4 ? `${at(path)}, ${at(parts.slice(0, 4).join("."))}` : at(path); };
const under = (unitId, topId) => { for (let u = R.unit(state, unitId); u; u = R.unit(state, u.parentId)) if (u.id === topId) return u.institutionId === R.institutionOf(state, unitId); return false; };
const has = (role) => me().roles.includes(role);
const nameOf = (id) => R.person(state, id)?.name ?? "-";
const unitName = (id) => R.unit(state, id).name;
const sees = (order) => has("auditor") || has("operator") || has("admin") || order.createdBy === ui.me || order.members.some((m) => m.personId === ui.me) || touches(order);
/** True when this person decided, or may decide, a step of the order. */
const touches = (order) => order.rounds.some((r) => r.decisions.some((d) => d.personId === ui.me)) || waitsFor(order) || (has("pejabat") && state.holders.some((x) => x.personId === ui.me && x.roleKey === "finance_verifier") && R.hasCost(order) && order.rounds.length > 0);
const waitsFor = (order) => { const s = R.openStep(order); return Boolean(s) && R.holdersOn(state, s.unitId, s.roleKey, R.TODAY).some((x) => x.personId === ui.me); };
const seesCost = (order) => has("auditor") || order.createdBy === ui.me || order.members.some((m) => m.personId === ui.me) || touches(order);
const queue = () => state.orders.filter(waitsFor).sort((a, b) => R.openStep(a).openedAt - R.openStep(b).openedAt);
const toIssue = () => state.orders.filter((o) => o.status === "approved" && R.modeOf(state, o.unitId) !== "srikandi");
const MODES = { paper: "Kertas", ssk_sign: "TTE lewat SSK", srikandi: "SRIKANDI" };

// --------------------------------------------------------------- components
const button = (label, action, { tone = "", id, name, disabled, type = "button" } = {}) =>
  h`<button type="${type}" class="btn ${tone}" data-do="${action}"${id ? h` data-id="${id}"` : ""}${disabled ? h` disabled` : ""}>${name ? icon(name) : ""}${label}</button>`;
const link = (label, to, tone = "", name) => h`<a class="btn ${tone}" href="#/${to}">${name ? icon(name) : ""}${label}</a>`;
const field = (id, label, control, { hint, optional } = {}) => {
  const error = ui.errors[id];
  return h`<div class="field ${error ? "invalid" : ""}"><label for="${id}">${label}${optional ? h` <span class="optional">(opsional)</span>` : ""}</label>${hint ? h`<p class="hint" id="${id}-hint">${hint}</p>` : ""}${control}${error ? h`<p class="error" id="${id}-error">${icon("alert")}${error}</p>` : ""}</div>`;
};
const described = (id, hint) => [hint && `${id}-hint`, ui.errors[id] && `${id}-error`].filter(Boolean).join(" ");
const input = (id, label, value, { type = "text", hint, optional, attrs = "" } = {}) =>
  field(id, label, h`<input id="${id}" name="${id}" type="${type}" value="${value ?? ""}" aria-describedby="${described(id, hint)}" ${ui.errors[id] ? new Html('aria-invalid="true"') : ""} ${new Html(attrs)}>`, { hint, optional });
const textarea = (id, label, value, { hint, optional } = {}) => field(id, label, h`<textarea id="${id}" name="${id}" rows="3" aria-describedby="${described(id, hint)}">${value ?? ""}</textarea>`, { hint, optional });
const select = (id, label, options, value, opts = {}) => field(id, label, h`<select id="${id}" name="${id}" ${new Html(opts.attrs ?? "")}>${options.map(([v, t]) => h`<option value="${v}"${v === value ? h` selected` : ""}>${t}</option>`)}</select>`, opts);
const errorSummary = () => {
  const entries = Object.entries(ui.errors);
  return entries.length ? h`<div class="notice danger" role="alert" tabindex="-1" id="error-summary">${icon("alert")}<div><strong>Periksa ${entries.length} isian</strong><ul>${entries.map(([id, text]) => h`<li><a href="#${id}" data-do="focus" data-id="${id}">${text}</a></li>`)}</ul></div></div>` : "";
};
const notice = (tone, title, body, name = "alert") => h`<div class="notice ${tone}">${icon(name)}<div><strong>${title}</strong>${body ? h`<p>${body}</p>` : ""}</div></div>`;
const header = (title, lead, actions = "") => h`<header class="page-head"><div><h1 tabindex="-1">${title}</h1>${lead ? h`<p>${lead}</p>` : ""}</div><div class="actions">${actions}</div></header>`;
const facts = (rows) => h`<dl class="facts">${rows.filter(Boolean).map(([k, v]) => h`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;

/** The four list states every list must have. */
function listState(rows, { empty, emptyAction, render }) {
  if (ui.view === "loading") return h`<div class="card" aria-busy="true"><p class="visually-hidden">Memuat data</p>${[1, 2, 3].map(() => h`<div class="skeleton"></div>`)}</div>`;
  if (ui.view === "error") return h`<div class="card blank">${icon("alert")}<h2>Data gagal dimuat</h2><p>Sambungan terputus. Data Anda tidak berubah.</p>${button("Coba lagi", "retry", { tone: "primary" })}</div>`;
  if (rows.length) return render(rows);
  return ui.query[route().name] ? h`<div class="card blank">${icon("search")}<h2>Tidak ada yang cocok</h2><p>Tidak ada hasil untuk "${ui.query[route().name]}".</p>${button("Hapus pencarian", "clear-search")}</div>` : h`<div class="card blank">${icon("inbox")}<h2>${empty}</h2>${emptyAction ?? ""}</div>`;
}
const table = (columns, rows, caption) => h`<div class="card flush"><table><caption class="visually-hidden">${caption}</caption><thead><tr>${columns.map((c) => h`<th scope="col">${c}</th>`)}</tr></thead><tbody>${rows.map((cells) => h`<tr>${cells.map((cell, i) => i === 0 ? h`<th scope="row" data-label="${columns[i]}">${cell}</th>` : h`<td data-label="${columns[i]}">${cell}</td>`)}</tr>`)}</tbody></table></div>`;
const searchBox = (label) => h`<form class="search" data-submit="search" role="search"><label for="q" class="visually-hidden">${label}</label><input id="q" name="q" type="search" value="${ui.query[route().name] ?? ""}" placeholder="${label}"><button class="btn" type="submit">${icon("search")}Cari</button></form>`;
const matches = (...texts) => { const q = (ui.query[route().name] ?? "").toLowerCase(); return !q || texts.some((t) => t.toLowerCase().includes(q)); };

const steps = (order, list) => h`<ol class="steps">${list.map((s) => {
  const [label, name, tone] = STEP_STATE[s.state];
  return h`<li class="${tone}"><span class="dot">${icon(name)}</span><div><strong>${office(s)}</strong><span>${s.state === "skipped" ? `${label}, ${SKIP_REASON[s.skipReason]}` : h`${s.holderId ? nameOf(s.holderId) : "Belum ada pejabat"}${s.capacity && s.capacity !== "definitive" ? ` (${R.CAPACITIES[s.capacity]})` : ""}`}</span>${s.state === "skipped" ? "" : h`<span class="state">${label}</span>`}</div></li>`;
})}</ol>`;
const memberList = (members) => h`<ul class="plain">${members.map((m) => { const p = R.person(state, m.personId); return h`<li><strong>${p.name}</strong>${m.isLead ? h` <span class="tag">Ketua</span>` : ""}<br><span class="muted">${p.position}, NIP ${maskNip(p.nip)}</span></li>`; })}</ul>`;
const costTable = (costs) => h`<table class="inner"><thead><tr><th scope="col">Komponen</th><th scope="col" class="num">Jumlah</th></tr></thead><tbody>${costs.map((c) => h`<tr><td>${COMPONENTS[c.component]}${c.memberId ? `, ${nameOf(c.memberId)}` : ""}<br><span class="muted">${c.quantity.replace(".00", "")} ${c.unitLabel} x ${formatMoney(BigInt(c.unitPrice.replace(".", "")))}</span></td><td class="num">${formatMoney(R.lineAmount(c.quantity, c.unitPrice))}</td></tr>`)}</tbody></table>`;

// ------------------------------------------------------------------ screens
function homeScreen() {
  const mine = state.orders.filter((o) => o.createdBy === ui.me || o.members.some((m) => m.personId === ui.me));
  const fix = mine.filter((o) => o.status === "returned" && o.createdBy === ui.me);
  const waiting = queue(), issue = has("operator") ? toIssue() : [], agendas = state.agendas.filter((a) => !R.agendaDecisionBlock(state, a, ui.me));
  const todo = [
    ...fix.map((o) => [o.title, `${o.code} dikembalikan: ${o.events.at(-1).reason}`, `st/${o.id}`, "Perbaiki", "warning", "back"]),
    ...waiting.map((o) => [o.title, h`${o.code}, menunggu Anda sejak ${formatClock(R.openStep(o).openedAt)}${lateBadge(o)}`, `persetujuan/${o.id}`, "Tinjau", R.stepIsLate(state, R.openStep(o)) ? "warning" : "info", "clock"]),
    ...agendas.map((a) => [a.title, `Agenda dari ${nameOf(a.createdBy)} menunggu konfirmasi`, `agenda/${a.id}`, "Periksa", "info", "calendar"]),
    ...issue.map((o) => [o.title, `${o.code} sudah disetujui dan siap diterbitkan`, `dokumen/${o.id}`, "Terbitkan", "success", "doc"])
  ];
  for (const o of R.toSign(state, ui.me)) todo.push([o.title, `${o.code} menunggu tanda tangan elektronik Anda`, `tandatangan/${o.id}`, "Tandatangani", "info", "edit"]);
  if (has("operator")) for (const r of R.archiveQueue(state)) todo.push([r.order.title, `${r.order.code} ${r.purpose === "issue" ? "menunggu nomor dari SRIKANDI" : "belum didaftarkan di SRIKANDI"}`, `srikandi/${r.id}`, "Catat nomor", "info", "send"]);
  const guests = state.visits.filter((v) => v.hostId === ui.me && v.date === R.TODAY && v.status !== "cancelled" && pointOf(v.pointId).notifyHost);
  const ongoing = mine.filter((o) => ["in_review", "approved", "issued"].includes(o.status));
  return h`${header(`Selamat pagi, ${me().name}`, `${formatDate(R.TODAY)}. ${me().position}.`)}
    <section aria-labelledby="todo"><h2 id="todo">Perlu tindakan Anda</h2>
    ${todo.length ? h`<ul class="task-list">${todo.map(([title, text, to, label, tone, name], i) => h`<li class="card"><span class="dot ${tone}">${icon(name)}</span><div><strong>${title}</strong><p>${text}</p></div>${link(label, to, i === 0 ? "primary" : "")}</li>`)}</ul>` : h`<div class="card blank">${icon("check")}<h3>Tidak ada yang menunggu Anda</h3><p>Tugas baru akan muncul di sini.</p></div>`}</section>
    ${guests.length ? h`<section aria-labelledby="guests"><h2 id="guests">Tamu untuk Anda</h2><ul class="task-list">${guests.map((v) => h`<li class="card"><span class="dot info">${icon("users")}</span><div><strong>${v.name}</strong><p>${v.org}. ${v.purpose}. Datang ${v.arrivedAt} WIB, ${pointOf(v.pointId).name}.</p>${v.photo?.deleted ? "" : ui.photoOpen[v.id] ? h`${photoSvg(`Foto ${v.name}`)}<p class="hint">Pembukaan foto ini dicatat di jejak audit.</p>` : h`<div class="actions left"><button type="button" class="btn" data-do="photo-open" data-id="${v.id}" aria-label="Lihat foto ${v.name}">Lihat foto</button></div>`}</div>${badge(STATUS_VISIT[v.status])}</li>`)}</ul></section>` : ""}
    ${ongoing.length ? h`<section aria-labelledby="ongoing"><h2 id="ongoing">Surat Tugas saya yang berjalan</h2>${orderTable(ongoing)}</section>` : ""}`;
}

const orderTable = (orders) => table(["Surat Tugas", "Tanggal", "Status", "Posisi"], orders.map((o) => {
  const step = R.openStep(o);
  return [h`<a href="#/st/${o.id}">${o.title || "Tanpa perihal"}</a><br><span class="muted">${o.code}, ${unitName(o.unitId)}</span>`, o.startsOn ? formatRange(o.startsOn, o.endsOn) : "Belum diisi", badge(ORDER_STATUS[o.status]),
    step ? office(step) : o.status === "approved" ? "Operator surat" : o.documents.some((d) => d.mode === "ssk_sign" && d.status === "issued") ? "Menunggu TTE" : ["draft", "returned"].includes(o.status) ? nameOf(o.createdBy) : "Selesai"];
}), "Daftar Surat Tugas");

function agendaScreen() {
  const rows = state.agendas.filter((a) => (has("auditor") || has("operator") || has("admin") || ["J2", "J3", "J4"].includes(ui.me) && R.institutionOf(state, a.unitId) === "DIN" || under(a.unitId, me().unitId)) && matches(a.title, a.place));
  const tabs = h`<div class="tabs" role="group" aria-label="Tampilan agenda">${[["list", "Daftar"], ["month", "Kalender"]].map(([id, label]) => h`<button type="button" data-do="agenda-tab" data-id="${id}" aria-pressed="${ui.agendaTab === id}">${label}</button>`)}</div>`;
  const list = (items) => table(["Agenda", "Waktu", "Tempat", "Status"], items.map((a) => [h`<a href="#/agenda/${a.id}">${a.title}</a><br><span class="muted">${unitName(a.unitId)}</span>`, h`${formatRange(a.startsOn, a.endsOn)}<br><span class="muted">${a.time} WIB</span>`, a.place, badge(AGENDA_STATUS[a.status])]), "Daftar agenda");
  return h`${header("Agenda", "Kegiatan dalam cakupan unit Anda.", has("pegawai") && !has("admin") ? link("Buat agenda", "agenda-baru", "primary", "plus") : "")}
    <div class="toolbar">${searchBox("Cari judul atau tempat")}${tabs}</div>
    ${listState(rows, { empty: "Belum ada agenda", render: ui.agendaTab === "list" ? list : monthView })}`;
}

function monthView(items) {
  const month = "2027-02", first = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells = [...Array(first).fill(null), ...Array.from({ length: 28 }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  return h`<div class="card"><h2>Februari 2027</h2><ol class="month">${DAYS.map((d) => h`<li class="dow" aria-hidden="true">${d.slice(0, 3)}</li>`)}${cells.map((day) => {
    if (!day) return h`<li class="pad" aria-hidden="true"></li>`;
    const on = items.filter((a) => a.startsOn <= day && day <= a.endsOn && a.status !== "cancelled");
    return h`<li class="${day === R.TODAY ? "today" : ""} ${on.length ? "busy" : ""}"><span class="day">${Number(day.slice(8))}<span class="long"> Februari${day === R.TODAY ? ", hari ini" : ""}</span></span>${on.map((a) => h`<a href="#/agenda/${a.id}">${a.title}</a>`)}</li>`;
  })}</ol></div>`;
}

function agendaDetail(id) {
  const a = R.byId(state.agendas, id);
  if (!a) return missing();
  if (!has("auditor") && !has("admin") && !has("operator") && !["J2", "J3", "J4"].includes(ui.me) && !under(a.unitId, me().unitId)) return missing();
  const orders = state.orders.filter((o) => o.agendaId === a.id), block = R.agendaDecisionBlock(state, a, ui.me), mine = a.createdBy === ui.me;
  const primary = a.status === "confirmed" && has("pegawai") && me().unitId === a.unitId && !has("pejabat") ? button("Buat Surat Tugas", "order-from-agenda", { id: a.id, tone: "primary", name: "doc" })
    : a.status === "draft" && mine ? button("Ajukan ke pejabat unit", "propose-agenda", { id: a.id, tone: "primary", name: "arrow" })
    : !block ? button("Konfirmasi agenda", "confirm-agenda", { id: a.id, tone: "primary", name: "check" }) : "";
  return h`${back("agenda", "Agenda")}${header(a.title, unitName(a.unitId), primary)}
    ${a.status === "proposed" && block ? notice("info", "Menunggu konfirmasi", block, "clock") : ""}
    ${a.status === "draft" && a.note ? notice("warning", "Dikembalikan", a.note, "back") : ""}
    <div class="columns"><section class="card"><h2>Rincian</h2>${facts([["Status", badge(AGENDA_STATUS[a.status])], ["Tanggal", formatRange(a.startsOn, a.endsOn)], ["Pukul", `${a.time} WIB`], ["Tempat", a.place], ["Dibuat oleh", nameOf(a.createdBy)], a.description && ["Keterangan", a.description], a.status === "cancelled" && ["Alasan batal", a.note]])}
      <div class="actions left">${!block ? button("Kembalikan", "return-agenda", { id: a.id }) : ""}${["draft", "proposed", "confirmed"].includes(a.status) && mine ? button("Batalkan agenda", "cancel-agenda", { id: a.id, tone: "quiet-danger" }) : ""}</div></section>
    <section class="card"><h2>Surat Tugas dari agenda ini</h2>${orders.length ? h`<ul class="plain">${orders.map((o) => h`<li><a href="#/st/${o.id}">${o.code}</a> ${badge(ORDER_STATUS[o.status])}</li>`)}</ul>` : h`<p class="muted">Belum ada.</p>`}</section></div>${a.status === "confirmed" || a.share ? sharePanel(a) : ""}`;
}

/** UI-03, slice E1: what outsiders may know about this agenda, and who has read it. */
function sharePanel(a) {
  const s = a.share, block = R.shareBlock(state, a, ui.me), officer = R.answersFor(state, a.unitId, ui.me);
  if (!s) return h`<section class="card"><h2>Pemberitahuan ke wilayah</h2><p class="muted">Belum dibagikan. Hanya pegawai yang dapat melihat agenda ini.</p>${block ? "" : h`<div class="actions left">${link("Bagikan ke wilayah", `bagikan/${a.id}`, "", "send")}</div>`}</section>`;
  const readers = R.audienceOf(state, s.targets).filter((x) => R.STAKEHOLDER_LEVELS[x.level].acknowledge);
  return h`<section class="card"><h2>Pemberitahuan ke wilayah</h2>${s.status === "withdrawn" ? notice("danger", "Sudah ditarik", s.reason, "x") : ""}
    ${facts([["Judul untuk warga", s.title], s.note && ["Catatan", s.note], ["Tempat", s.place], ["Wilayah", s.targets.map(regionName).join("; ")]])}
    <h3>Sudah diterima oleh ${s.acks.length} dari ${readers.length}</h3><ul class="plain">${readers.map((x) => { const ack = s.acks.find((k) => k.stakeholderId === x.id); return h`<li>${x.position} ${badge(ack ? ["Diterima", "check", "success"] : ["Belum", "clock", "neutral"])}${ack ? h` <span class="muted">${formatClock(ack.at)}</span>` : ""}</li>`; })}</ul>
    ${officer ? h`<div class="actions left">${s.status === "published" ? button("Tarik pemberitahuan", "withdraw-share", { id: a.id, tone: "quiet-danger" }) : link("Bagikan ulang", `bagikan/${a.id}`, "", "send")}</div>` : ""}</section>`;
}
function shareForm(id) {
  const a = R.byId(state.agendas, id);
  if (!a || R.shareBlock(state, a, ui.me)) return missing();
  const f = ui.form ?? { shareTitle: "", shareNote: "", sharePlace: "", targets: [], confirmed: false };
  const seen = R.audienceOf(state, f.targets), narrow = f.targets.length > 0 && f.targets.every((t) => t.includes(".RT"));
  const depth = (path) => path.split(".").length;
  return h`${back(`agenda/${a.id}`, "Agenda")}${header("Bagikan ke wilayah", `Dari agenda ${a.title}, ${formatRange(a.startsOn, a.endsOn)}.`)}${errorSummary()}
    <form class="card form" data-submit="share-agenda" data-id="${a.id}" data-live="share" novalidate>
      ${notice("info", "Tulis untuk warga", "Judul agenda internal tidak ikut terkirim. Nama petugas, biaya, dan nomor surat tidak pernah tampil di luar.")}
      ${input("shareTitle", "Judul untuk warga", f.shareTitle, { hint: "Jangan menyebut nama, rumah, atau penyakit warga." })}${input("sharePlace", "Tempat", f.sharePlace)}${textarea("shareNote", "Yang perlu disiapkan", f.shareNote, { optional: true })}
      <fieldset id="targets" tabindex="-1"><legend>Wilayah yang diberi tahu</legend>${ui.errors.targets ? h`<p class="error">${icon("alert")}${ui.errors.targets}</p>` : ""}<ul class="tree">${R.shareRegions(state, a.unitId).map((r) => h`<li class="level-${depth(r.path)}"><label><input type="checkbox" name="targets" value="${r.path}"${f.targets.includes(r.path) ? h` checked` : ""}>${r.name}</label></li>`)}</ul></fieldset>
      <div id="audience" aria-live="polite">${f.targets.length ? h`<h3>Yang akan melihat</h3><p>${seen.map((x) => x.position).join(", ") || "Belum ada akun di wilayah ini"}.</p>${narrow ? notice("warning", "Wilayahnya sempit", "Di lingkungan sekecil RT, warga mudah menebak siapa yang didatangi. Pastikan kegiatan ini bukan penyelidikan kasus atau kunjungan ke satu keluarga.") : ""}` : h`<p class="muted">Pilih wilayah untuk melihat siapa yang akan menerima.</p>`}</div>
      <div class="field ${ui.errors.confirmed ? "invalid" : ""}"><label class="check"><input type="checkbox" id="confirmed" name="confirmed"${f.confirmed ? h` checked` : ""}>Ringkasan ini tidak mengungkap kondisi kesehatan warga</label>${ui.errors.confirmed ? h`<p class="error">${icon("alert")}${ui.errors.confirmed}</p>` : ""}</div>
      <div class="actions left"><button class="btn primary" type="submit">Bagikan</button>${link("Batal", `agenda/${a.id}`)}</div></form>`;
}

// ------------------------------------------------- slice E1: partner screens
const expired = () => h`${header("Akses berakhir")}${notice("warning", "Anda tidak dapat membuka jadwal", R.accessBlock(partner()))}`;
function scheduleScreen(id) {
  if (R.accessBlock(partner())) return expired();
  if (!R.STAKEHOLDER_LEVELS[partner().level].schedule) return missing();
  const rows = R.schedulesFor(state, ui.me), item = id && rows.find((x) => x.id === id), may = R.STAKEHOLDER_LEVELS[partner().level].acknowledge;
  const when = (x) => `${formatRange(x.startsOn, x.endsOn)}, ${x.time} WIB`;
  if (id && !item) return missing();
  if (item) return h`${back("jadwal", "Jadwal kegiatan")}${header(item.title, when(item), may && item.status === "published" && !item.acknowledgedAt ? button("Sudah saya terima", "acknowledge", { id: item.id, tone: "primary", name: "check" }) : "")}
    ${item.status === "withdrawn" ? notice("danger", "Batal", item.reason, "x") : item.acknowledgedAt ? notice("success", "Sudah Anda terima", formatClock(item.acknowledgedAt), "check") : ""}
    <section class="card"><h2>Rincian</h2>${facts([["Tempat", item.place], ["Wilayah", item.targets.map(regionName).join("; ")], item.note && ["Yang perlu disiapkan", item.note], ["Yang dapat dihubungi", item.contact]])}</section>`;
  return h`${header("Jadwal kegiatan", `${regionName(partner().path)}. Kegiatan kesehatan yang diberitahukan kepada wilayah Anda.`)}
    ${listState(rows, { empty: "Belum ada kegiatan untuk wilayah Anda", render: (items) => h`<ul class="task-list">${items.map((x) => h`<li class="card"><span class="dot ${x.status === "withdrawn" ? "danger" : "info"}">${icon(x.status === "withdrawn" ? "x" : "calendar")}</span><div><strong>${x.title}</strong><p>${when(x)}<br>${x.place}</p>${x.status === "withdrawn" ? badge(["Batal", "x", "danger"]) : x.acknowledgedAt ? badge(["Diterima", "check", "success"]) : may ? badge(["Baru", "clock", "info"]) : ""}</div><a class="btn" href="#/jadwal/${x.id}" aria-label="Buka ${x.title}">Buka</a></li>`)}</ul>` })}`;
}
function summaryScreen() {
  if (R.accessBlock(partner())) return expired();
  const s = R.summaryFor(state, ui.me);
  if (!s) return missing();
  const bars = (rows, label, name = (x) => x) => h`<section class="card"><h2>${label}</h2><table class="inner"><thead><tr><th scope="col">Nama</th><th scope="col" class="num">Kegiatan</th></tr></thead><tbody>${rows.map(([k, n]) => h`<tr><td>${name(k)}</td><td class="num">${n}</td></tr>`)}</tbody></table></section>`;
  return h`${header("Rekap kegiatan", `${regionName(partner().path)}, Februari 2027. Hanya kegiatan yang diberitahukan ke wilayah.`)}<section class="card"><p class="figure"><strong>${s.total}</strong> kegiatan</p><p class="muted">Judul, tempat, dan petugas tidak termasuk dalam rekap.</p></section><div class="columns even">${bars(s.byUnit, "Menurut unit")}${bars(s.byRegion, "Menurut wilayah", regionName)}</div>`;
}
function partnersScreen() {
  if (!has("admin") && !has("auditor")) return missing();
  const ends = (s) => R.accessBlock(s) ? ["Berakhir", "x", "neutral"] : ["Berlaku", "check", "success"];
  const villages = state.regions.filter((r) => r.level === "desa"), count = (path, level) => state.regions.filter((r) => r.level === level && r.path.startsWith(`${path}.`)).length;
  return h`${header("Akses mitra wilayah", "Akun di luar dinas. Semuanya bernama, berwilayah, dan bertanggal akhir.", has("admin") ? link("Beri akses", "mitra-baru", "primary", "plus") : "")}
    ${table(["Pemegang akun", "Jenjang", "Wilayah", "Sampai", "Keadaan"], state.stakeholders.map((s) => [h`${s.position}<br><span class="muted">${s.name}, ${s.decree}</span>`, R.STAKEHOLDER_LEVELS[s.level].name, regionName(s.path), formatDate(s.to), h`${badge(ends(s))}${has("admin") && !R.accessBlock(s) ? h` <button type="button" class="btn" data-do="revoke-partner" data-id="${s.id}" aria-label="Akhiri akses ${s.position}">Akhiri</button>` : ""}`]), "Akses mitra")}
    <section class="group"><h2>RW dan RT</h2>${table(["Desa atau kelurahan", "RW", "RT"], villages.map((v) => [v.name, String(count(v.path, "rw")), String(count(v.path, "rt"))]), "RW dan RT per desa")}</section>`;
}
function partnerForm() {
  if (!has("admin")) return missing();
  const f = ui.form ?? { level: "desa", from: R.TODAY };
  return h`${back("mitra", "Akses mitra wilayah")}${header("Beri akses mitra", "Satu akun untuk satu orang. Pegawai dinas tidak dapat menjadi mitra.")}${errorSummary()}
    <form class="card form" data-submit="assign-partner" novalidate>${input("name", "Nama", f.name)}${input("position", "Jabatan", f.position, { hint: "Misalnya Ketua RT 003." })}
      ${select("level", "Jenjang", Object.entries(R.STAKEHOLDER_LEVELS).map(([k, v]) => [k, v.name]), f.level, { attrs: 'data-change="partner-level"' })}
      ${f.level === "nasional" ? "" : select("path", "Wilayah", [["", "Pilih wilayah"], ...state.regions.filter((r) => r.level === f.level).map((r) => [r.path, regionName(r.path)])], f.path ?? "")}
      ${input("decree", "Nomor surat penunjukan atau permohonan", f.decree)}<div class="pair">${input("from", "Mulai", f.from, { type: "date" })}${input("to", "Sampai", f.to, { type: "date", hint: "Wajib. Mengikuti masa jabatan." })}</div>
      <div class="actions left"><button class="btn primary" type="submit">Beri akses</button>${link("Batal", "mitra")}</div></form>`;
}

function agendaForm() {
  const f = ui.form ?? {};
  return h`${back("agenda", "Agenda")}${header("Buat agenda", "Agenda disimpan sebagai draf sampai Anda mengajukannya.")}${errorSummary()}
    <form class="card form" data-submit="save-agenda" novalidate>${input("title", "Judul kegiatan", f.title)}
      <div class="pair">${input("startsOn", "Tanggal mulai", f.startsOn, { type: "date" })}${input("endsOn", "Tanggal selesai", f.endsOn, { type: "date" })}</div>
      ${input("time", "Pukul mulai", f.time ?? "08:00", { type: "time" })}${input("place", "Tempat", f.place)}
      ${textarea("description", "Keterangan", f.description, { optional: true, hint: "Jangan menulis nama atau data pasien." })}
      <div class="actions left"><button class="btn primary" type="submit">Simpan draf</button>${link("Batal", "agenda")}</div></form>`;
}

function ordersScreen() {
  const rows = state.orders.filter((o) => sees(o) && matches(o.title, o.code, ...o.members.map((m) => nameOf(m.personId)))).reverse();
  const canCreate = has("pegawai") && !has("admin");
  return h`${header("Surat Tugas", has("pegawai") && !has("pejabat") ? "Yang Anda buat atau laksanakan." : "Dalam cakupan Anda.", canCreate ? button("Buat Surat Tugas", "new-order", { tone: "primary", name: "plus" }) : "")}
    <div class="toolbar">${searchBox("Cari perihal, kode, atau pelaksana")}</div>${listState(rows, { empty: "Belum ada Surat Tugas", render: orderTable })}`;
}

const WIZARD = ["Tugas", "Pelaksana", "Tujuan", "Biaya", "Periksa"];
const STEP_OF = (key) => key.startsWith("members") ? 2 : /^(destinations|place|arriveOn)/.test(key) ? 3 : /^(cost|depart)/.test(key) ? 4 : 1;
function wizard(id) {
  const o = R.byId(state.orders, id);
  if (!o || o.createdBy !== ui.me) return missing();
  if (!["draft", "returned"].includes(o.status)) return orderDetail(id);
  const last = o.status === "returned" ? o.events.findLast((e) => e.reason) : null;
  const body = [stepTask, stepMembers, stepDestinations, stepCosts, stepReview][ui.step - 1](o);
  return h`${back(`st/${o.id}`, "Surat Tugas")}${header(o.status === "returned" ? "Perbaiki Surat Tugas" : "Buat Surat Tugas", `${o.code}. Draf tersimpan setiap kali Anda pindah langkah.`)}
    ${last ? notice("warning", `Dikembalikan ${lower(officeOf(o, last))}`, last.reason, "back") : ""}
    <nav aria-label="Langkah pengisian"><ol class="wizard">${WIZARD.map((label, i) => h`<li class="${i + 1 < ui.step ? "done" : ""}"><button type="button" data-do="goto-step" data-id="${i + 1}" ${ui.step === i + 1 ? new Html('aria-current="step"') : ""}><span>${i + 1}</span>${label}</button></li>`)}</ol></nav>
    ${errorSummary()}${body}`;
}
const wizardActions = (label = "Lanjut") => h`<div class="actions left">${ui.step > 1 ? button("Kembali", "prev-step") : ""}<button class="btn primary" type="submit">${label}</button></div>`;
const stepTask = (o) => h`<form class="card form" data-submit="step-task" novalidate><h2>Tugas apa, kapan?</h2>
  ${o.agendaId ? notice("info", "Disalin dari agenda", `${R.byId(state.agendas, o.agendaId).title}, ${formatRange(...o.agendaDates)}. Perubahan agenda tidak mengubah Surat Tugas ini.`, "calendar") : ""}
  ${input("title", "Perihal", o.title)}${textarea("taskText", "Uraian tugas", o.taskText, { hint: "Jangan menulis nama atau data pasien." })}
  ${o.agendaId ? "" : input("basisText", "Dasar penugasan", o.basisText, { hint: "Misalnya nomor undangan atau hasil rapat." })}
  <div class="pair">${input("startsOn", "Tanggal mulai", o.startsOn, { type: "date" })}${input("endsOn", "Tanggal selesai", o.endsOn, { type: "date" })}</div>${wizardActions()}</form>`;
function stepMembers(o) {
  const found = state.people.filter((p) => !o.members.some((m) => m.personId === p.id) && R.institutionOf(state, p.unitId) === R.institutionOf(state, o.unitId) && (!ui.staffQuery || `${p.name} ${p.position}`.toLowerCase().includes(ui.staffQuery.toLowerCase()))).slice(0, 5);
  return h`<form class="card form" data-submit="step-members" novalidate><h2>Siapa yang bertugas?</h2>
    <div id="members" tabindex="-1">${o.members.length ? h`<ul class="rows">${o.members.map((m) => { const p = R.person(state, m.personId); return h`<li><div><strong>${p.name}</strong>${m.isLead ? h` <span class="tag">Ketua</span>` : ""}<br><span class="muted">${p.position}, NIP ${maskNip(p.nip)}</span></div><div class="actions">${m.isLead ? "" : button("Jadikan ketua", "lead", { id: p.id })}<button type="button" class="btn icon-only" data-do="remove-member" data-id="${p.id}" aria-label="Hapus ${p.name}">${icon("trash")}</button></div></li>`; })}</ul>` : h`<p class="muted">Belum ada pelaksana.</p>`}</div>
    ${input("staff", "Tambah pegawai", ui.staffQuery, { hint: "Cari nama atau jabatan. Pangkat dan jabatan diambil dari data pegawai.", type: "search", attrs: 'data-live="staff" autocomplete="off"' })}
    <ul class="rows picker">${found.map((p) => h`<li><div><strong>${p.name}</strong><br><span class="muted">${p.position}, ${unitName(p.unitId)}</span></div><button type="button" class="btn" data-do="add-member" data-id="${p.id}" aria-label="Tambah ${p.name}">${icon("plus")}Tambah</button></li>`)}</ul>${wizardActions()}</form>`;
}
const stepDestinations = (o) => h`<form class="card form" data-submit="step-destinations" novalidate><h2>Ke mana?</h2><p class="muted">Surat Tugas berlaku ${o.startsOn && o.endsOn ? formatRange(o.startsOn, o.endsOn) : "pada tanggal yang belum diisi"}.</p>
  ${o.destinations.map((d, i) => h`<fieldset><legend>Tujuan ${i + 1}</legend>${input(`place-${i}`, "Tempat", d.place)}<div class="pair">${input(`arriveOn-${i}`, "Tiba", d.arriveOn, { type: "date" })}${input(`leaveOn-${i}`, "Berangkat kembali", d.leaveOn, { type: "date" })}</div>${o.destinations.length > 1 ? button(`Hapus tujuan ${i + 1}`, "remove-destination", { id: i, name: "trash" }) : ""}</fieldset>`)}
  ${button("Tambah tujuan", "add-destination", { name: "plus" })}${wizardActions()}</form>`;
const stepCosts = (o) => h`<form class="card form" data-submit="step-costs" novalidate><h2>Berapa rencana biayanya?</h2>
  ${o.costs.length === 0 ? h`<p>Tanpa biaya, SPD tidak diterbitkan dan langkah keuangan dilewati. Persetujuan pejabat akhir tetap diperlukan.</p>` : o.costs.map((c, i) => h`<fieldset><legend>Baris ${i + 1}</legend>
    <div class="pair">${select(`component-${i}`, "Komponen", Object.entries(COMPONENTS), c.component)}${select(`member-${i}`, "Untuk", [["", "Bersama"], ...o.members.map((m) => [m.personId, nameOf(m.personId)])], c.memberId ?? "")}</div>
    <div class="triple">${input(`cost-quantity-${i}`, "Volume", c.quantity.replace(".00", ""), { attrs: 'inputmode="decimal"' })}${select(`unit-${i}`, "Satuan", ["hari", "malam", "kali", "orang"].map((u) => [u, u]), c.unitLabel)}${input(`cost-price-${i}`, "Harga satuan (Rp)", c.unitPrice.replace(".00", ""), { attrs: 'inputmode="numeric"' })}</div>
    <div class="line-foot">${button(`Hapus baris ${i + 1}`, "remove-cost", { id: i, name: "trash" })}<strong>${formatMoney(R.lineAmount(c.quantity, c.unitPrice))}</strong></div></fieldset>`)}
  ${button("Tambah biaya", "add-cost", { name: "plus" })}${o.costs.length ? h`<fieldset><legend>Untuk SPD</legend><div class="pair">${input("departFrom", "Tempat berangkat", o.departFrom)}${select("transportMode", "Alat angkut", ["Kendaraan dinas", "Kendaraan umum", "Kendaraan pribadi", "Pesawat udara", "Kapal"].map((x) => [x, x]), o.transportMode)}</div></fieldset>` : ""}${o.costs.length ? h`<p class="total"><span>Total, dihitung sistem</span><strong>${formatMoney(R.totalCents(o))}</strong></p>` : ""}${wizardActions()}</form>`;
function stepReview(o) {
  const conflicts = R.conflictsOf(state, o), blocked = conflicts.some((c) => c.severity === "block");
  let chain, stuck, problem;
  try { chain = R.previewSteps(state, o).steps; stuck = chain.find((s) => s.state === "waiting" && !s.holderId); } catch (error) { problem = error.message; }
  const days = o.agendaDates && dayCount(o.startsOn, o.endsOn) > dayCount(...o.agendaDates);
  return h`<form class="card form" data-submit="submit-order" novalidate><h2>Periksa sebelum mengajukan</h2>
    ${conflicts.map((c) => notice(c.severity === "block" ? "danger" : "warning", c.severity === "block" ? "Tanggal bentrok" : "Tanggal bersamaan", `${nameOf(c.personId)} juga tercantum pada ${c.other.code}, ${formatRange(c.other.startsOn, c.other.endsOn)}. ${c.severity === "block" ? "Keduanya berbiaya, jadi tidak dapat diajukan." : "Penyetuju akan melihat peringatan ini."}`))}
    ${days ? notice("warning", "Lebih lama dari agendanya", `Agenda berlangsung ${dayCount(...o.agendaDates)} hari, Surat Tugas ini ${dayCount(o.startsOn, o.endsOn)} hari.`) : ""}
    ${problem ? notice("danger", "Alur belum tersedia", problem) : ""}${stuck ? notice("danger", "Tidak ada pejabat untuk satu langkah", `${office(stuck)} adalah pembuat atau pelaksana Surat Tugas ini, atau jabatannya kosong. Minta admin menetapkan Plh.`) : ""}
    ${summary(o)}<h3>Yang akan menyetujui</h3>${chain ? steps(o, chain) : ""}
    <p class="muted">Setelah diajukan, isinya terkunci sampai dikembalikan atau selesai.</p><div class="actions left">${button("Kembali", "prev-step")}<button class="btn primary" type="submit"${blocked || stuck || problem ? h` disabled` : ""}>${o.rounds.length ? "Ajukan ulang" : "Ajukan"}</button></div></form>`;
}
const summary = (o, changed = new Set()) => {
  const mark = (label, key, value) => [changed.has(key) ? h`${label} <span class="tag changed">Berubah</span>` : label, value];
  return facts([mark("Perihal", "title", o.title), mark("Uraian tugas", "taskText", o.taskText), o.basisText && ["Dasar", o.basisText], o.agendaId && ["Agenda", R.byId(state.agendas, o.agendaId).title],
    mark("Tanggal", "dates", `${formatRange(o.startsOn, o.endsOn)} (${dayCount(o.startsOn, o.endsOn)} hari)`), mark("Pelaksana", "members", memberList(o.members)),
    mark("Tujuan", "destinations", h`<ul class="plain">${o.destinations.map((d) => h`<li>${d.place}<br><span class="muted">${formatRange(d.arriveOn, d.leaveOn)}</span></li>`)}</ul>`),
    mark("Biaya", "costs", !R.hasCost(o) ? "Tidak berbiaya" : seesCost(o) ? h`<details><summary>${formatMoney(R.totalCents(o))}</summary>${costTable(o.costs)}</details>` : "Berbiaya. Rinciannya tidak ditampilkan untuk peran Anda.")]);
};
const timeline = (o) => h`<ol class="timeline">${[...o.events].reverse().map((e) => h`<li><time>${formatClock(e.at)}</time><div><strong>${e.summary}</strong> oleh ${nameOf(e.actorId)}${e.roleKey ? h`, ${lower(officeOf(o, e))}${e.capacity !== "definitive" ? ` (${R.CAPACITIES[e.capacity]})` : ""}` : ""}${e.reason ? h`<blockquote>${e.reason}</blockquote>` : ""}${e.round > 1 || o.rounds.length > 1 ? h`<span class="muted">Putaran ${e.round}</span>` : ""}</div></li>`)}</ol>`;

function orderDetail(id) {
  const o = R.byId(state.orders, id);
  if (!o || !sees(o)) return missing();
  const mine = o.createdBy === ui.me, step = R.openStep(o), round = R.currentRound(o);
  const primary = ["draft", "returned"].includes(o.status) && mine ? link(o.status === "returned" ? "Perbaiki" : "Lanjutkan mengisi", `st/${o.id}/ubah`, "primary", "edit")
    : step && !R.decisionBlock(state, o, ui.me) ? link("Tinjau", `persetujuan/${o.id}`, "primary", "check")
    : o.status === "approved" && has("operator") ? link("Terbitkan", `dokumen/${o.id}`, "primary", "doc")
    : o.documents.length ? link("Lihat dokumen", `dokumen/${o.id}`, "primary", "doc") : "";
  const where = step ? notice("info", `Menunggu ${lower(office(step))}`, `${step.holderId ? nameOf(step.holderId) : "Belum ada pejabat"}, sejak ${formatClock(step.openedAt)}.`, "clock")
    : o.status === "returned" ? notice("warning", "Perlu diperbaiki", o.events.findLast((e) => e.reason).reason, "back") : o.status === "approved" ? notice("success", "Disetujui semua", "Operator surat akan menerbitkan dan memberi nomor.", "check")
    : ["rejected", "cancelled", "revoked"].includes(o.status) ? notice("danger", ORDER_STATUS[o.status][0], o.events.findLast((e) => e.reason).reason, "x") : "";
  return h`${back("st", "Surat Tugas")}${header(o.title || "Surat Tugas tanpa perihal", h`${o.code} ${badge(ORDER_STATUS[o.status])}`, primary)}${where}
    <div class="columns"><section class="card"><h2>Isi</h2>${o.members.length && o.startsOn ? summary(o) : h`<p class="muted">Belum lengkap.</p>`}${mine && ["draft", "in_review", "returned", "approved"].includes(o.status) ? h`<div class="actions left">${button("Batalkan Surat Tugas", "cancel-order", { id: o.id, tone: "quiet-danger" })}</div>` : ""}</section>
    <div class="stack">${round ? h`<section class="card"><h2>Persetujuan${round.no > 1 ? `, putaran ${round.no}` : ""}</h2>${steps(o, round.steps)}</section>` : ""}<section class="card"><h2>Riwayat</h2>${o.events.length ? timeline(o) : h`<p class="muted">Belum diajukan.</p>`}</section></div></div>`;
}

function queueScreen(id) {
  const rows = queue(), o = id && R.byId(state.orders, id);
  if (!has("pejabat")) return h`${header("Persetujuan")}${notice("info", "Khusus pejabat", "Peran Anda tidak membuka antrean persetujuan.")}`;
  const list = listState(rows, { empty: "Tidak ada Surat Tugas yang menunggu Anda", render: (items) => h`<ol class="queue">${items.map((x) => h`<li><a class="card" href="#/persetujuan/${x.id}" ${x === o ? new Html('aria-current="true"') : ""}><strong>${x.title}</strong><span>${x.code}, ${formatRange(x.startsOn, x.endsOn)}</span><span class="muted">Menunggu sejak ${formatClock(R.openStep(x).openedAt)}${lateBadge(x)}</span></a></li>`)}</ol>` });
  return h`${header("Persetujuan", "Yang paling lama menunggu berada di atas.")}<div class="review ${o ? "has-detail" : ""}"><div class="review-list">${list}</div>${o ? reviewPane(o) : rows.length ? h`<div class="card blank wide-only">${icon("inbox")}<h2>Pilih Surat Tugas untuk ditinjau</h2></div>` : ""}</div>`;
}
function reviewPane(o) {
  if (!sees(o)) return missing();
  const block = R.decisionBlock(state, o, ui.me), step = R.openStep(o), round = R.currentRound(o), prior = o.rounds.at(-2)?.snapshot, changed = new Set();
  if (prior) {
    for (const key of ["title", "taskText", "members", "destinations", "costs"]) if (JSON.stringify(prior[key]) !== JSON.stringify(o[key])) changed.add(key);
    if (prior.startsOn !== o.startsOn || prior.endsOn !== o.endsOn) changed.add("dates");
  }
  const conflicts = R.conflictsOf(state, o), longer = o.agendaDates && dayCount(o.startsOn, o.endsOn) > dayCount(...o.agendaDates);
  return h`<section class="card detail" aria-labelledby="review-title"><a class="back narrow-only" href="#/persetujuan">${icon("back")}Antrean</a><h2 id="review-title" tabindex="-1">${o.title}</h2><p class="muted">${o.code}, dibuat ${nameOf(o.createdBy)}, ${unitName(o.unitId)}${round.no > 1 ? `, putaran ${round.no}` : ""}</p>
    ${longer ? notice("warning", "Lebih lama dari agendanya", `Agenda ${formatRange(...o.agendaDates)}, Surat Tugas ${formatRange(o.startsOn, o.endsOn)}.`) : ""}${conflicts.map((c) => notice("warning", "Tanggal bersamaan", `${nameOf(c.personId)} juga tercantum pada ${c.other.code}.`))}
    ${summary(o, changed)}<h3>Langkah persetujuan</h3>${steps(o, round.steps)}
    ${step && !block ? h`<div class="decision">${button("Setujui", "approve", { id: o.id, tone: "primary", name: "check" })}${button("Kembalikan", "return-order", { id: o.id, name: "back" })}${button("Tolak", "reject-order", { id: o.id, tone: "quiet-danger" })}</div>` : notice("info", "Tidak dapat diputuskan", block)}</section>`;
}

function documentsScreen() {
  const rows = state.orders.filter((o) => (o.status === "approved" ? has("operator") : o.documents.length > 0) && sees(o) && matches(o.title, o.code, ...o.documents.map((d) => d.number.text)));
  return h`${header("Dokumen", has("operator") ? "Terbitkan yang sudah disetujui, lalu unggah pindaiannya." : "Dokumen terbit dalam cakupan Anda.", link("Buku nomor", "buku-nomor"))}<div class="toolbar">${searchBox("Cari perihal, kode, atau nomor")}</div>
    ${listState(rows, { empty: "Belum ada dokumen", render: (items) => table(["Surat Tugas", "Nomor ST", "Status"], items.map((o) => [h`<a href="#/dokumen/${o.id}">${o.title}</a><br><span class="muted">${o.code}</span>`, o.documents[0]?.number.text ?? "Belum bernomor", badge(ORDER_STATUS[o.status])]), "Daftar dokumen") })}`;
}
function documentDetail(id) {
  const o = R.byId(state.orders, id);
  if (!o || !sees(o)) return missing();
  const issueBlocked = R.issueBlock(state, o, ui.me), revokeBlocked = R.revokeBlock(state, o, ui.me);
  if (!o.documents.length) return h`${back("dokumen", "Dokumen")}${header("Terbitkan dokumen", `${o.title}, ${o.code}`)}${issueBlocked ? notice("info", "Belum dapat diterbitkan", issueBlocked) : h`${errorSummary()}<form class="card form" data-submit="issue" data-id="${o.id}" novalidate>
      <p>Yang akan terbit: <strong>1 Surat Tugas${R.hasCost(o) ? ` dan ${o.members.length} SPD` : ""}</strong>. Nomor diberikan setelah Anda menekan Terbitkan dan tidak dapat dipakai ulang. Jalur Surat Tugas: <strong>${MODES[R.modeOf(state, o.unitId)]}</strong>.</p>${input("datedOn", "Tanggal naskah", R.TODAY, { type: "date" })}${summary(o)}<div class="actions left"><button class="btn primary" type="submit">Terbitkan dan beri nomor</button></div></form>`}`;
  return h`${back("dokumen", "Dokumen")}${header(o.title, h`${o.code} ${badge(ORDER_STATUS[o.status])}`, !revokeBlocked ? button("Cabut dokumen", "revoke", { id: o.id, tone: "quiet-danger" }) : "")}
    ${o.status === "revoked" ? notice("danger", "Dicabut", o.events.at(-1).reason, "x") : o.status === "issued" && has("operator") ? (o.documents.some((d) => d.mode === "ssk_sign") ? notice("info", "Menunggu tanda tangan elektronik", "Penanda tangan menerima tugasnya di Beranda. SPD tetap dicetak dan ditandatangani basah.", "clock") : notice("info", "Langkah berikutnya", "Cetak, mintakan tanda tangan, lalu unggah pindaiannya di bawah.", "print")) : ""}
    <ul class="doc-list">${o.documents.map((d) => h`<li class="card"><div><h2>${d.type === "st" ? "Surat Tugas" : `SPD ${nameOf(d.memberId)}`}</h2><p class="mono">${d.number.text}</p>${d.file ? h`<p class="muted">${d.file.name}, ${d.file.size < 1048576 ? `${Math.max(1, Math.round(d.file.size / 1024))} KB` : `${(d.file.size / 1048576).toFixed(1).replace(".", ",")} MB`}</p>` : h`<p class="muted">${d.mode === "ssk_sign" ? (d.signature?.state === "signed" ? `Ditandatangani elektronik, ${formatClock(d.signature.at)}` : "Menunggu tanda tangan elektronik") : d.mode === "srikandi" ? "Naskahnya berada di SRIKANDI" : "Pindaian belum diunggah"}</p>`}</div>
      <div class="actions">${d.mode === "srikandi" ? "" : link(d.mode === "ssk_sign" ? "Lihat naskah" : "Pratinjau cetak", `cetak/${o.id}/${d.id}`, "", "print")}${d.mode === "ssk_sign" && d.status === "issued" && has("operator") ? button("Alihkan ke kertas", "to-paper", { id: `${o.id}/${d.id}` }) : ""}${d.mode === "ssk_sign" && d.status !== "issued" ? link("Cek keaslian", `verifikasi/${d.code}`, "", "check") : ""}${has("operator") && d.mode === "paper" && d.status !== "revoked" ? h`<label class="btn file">${icon("upload")}${d.file ? "Ganti pindaian" : "Unggah pindaian"}<input type="file" class="visually-hidden" accept="application/pdf" data-upload="${d.id}" data-order="${o.id}" aria-label="Unggah pindaian ${d.number.text}"></label>` : ""}</div></li>`)}</ul>`;
}
const ledgerScreen = () => h`${back("dokumen", "Dokumen")}${header("Buku nomor", "Setiap nomor yang pernah diberikan. Nomor batal tetap tercatat dan tidak dipakai ulang.")}
  ${table(["Nomor", "Jenis", "Status", "Alasan batal"], [...state.numbers].reverse().map((n) => [h`<span class="mono">${n.text}</span>`, n.type.toUpperCase(), badge(n.status === "issued" ? ["Terpakai", "check", "success"] : ["Batal", "x", "danger"]), n.voidReason ?? "-"]), "Buku nomor")}`;

const LONG = { st: "Surat Tugas", spd: "Surat Perjalanan Dinas" };
/** Form and wording: Perbup Kotawaringin Barat 7/2025, Lampiran I. The mapping is in docs/ssk/naskah-cetak.md. */
function printScreen(orderId, docId) {
  const o = R.byId(state.orders, orderId), d = o && R.byId(o.documents, docId);
  if (!d || !sees(o)) return missing();
  const template = state.templates.find((t) => t.type === d.type && t.version === d.templateVersion);
  if (d.mode === "ssk_sign") return h`<div class="no-print">${back(`dokumen/${o.id}`, "Dokumen")}${header("Naskah elektronik", "Bentuk menurut Perbup 7/2025. Yang sah adalah berkasnya; cetakannya hanya salinan.")}${d.status === "issued" ? notice("warning", "Belum ditandatangani", "Jangan dibagikan dulu.") : ""}</div>${dutySheet(o, d)}`;
  return h`<div class="no-print">${back(`dokumen/${o.id}`, "Dokumen")}${header("Pratinjau cetak", `${LONG[d.type]}, A4. ${d.type === "spd" ? "Cetak bolak-balik. " : ""}Bentuk menurut ${template.basis}.`, button("Cetak", "print", { tone: "primary", name: "print" }))}
      ${notice("info", "Setelah dicetak", "Paraf dan tanda tangan memakai tinta biru tua, stempel memakai tinta ungu. Logo daerah dipasang admin dan belum ada di prototipe.", "print")}</div>
    ${d.type === "st" ? dutySheet(o, d) : [travelFront(o, d, template), travelBack(o, d, template)]}`;
}
const sheet = (d, body, label) => h`<article class="paper ${d.status === "revoked" ? "revoked" : ""}" aria-label="${label}">${body}</article>`;
const kop = (o) => { const k = R.letterhead(state, o.unitId); return h`<div class="kop"><span class="logo">Logo daerah</span><div>${k.lines.map((line, i) => i === k.lines.length - 1 ? h`<strong class="kop-own">${line}</strong>` : i === 0 ? h`<span class="kop-line">${line}</span>` : h`<strong class="kop-line">${line}</strong>`)}<span class="kop-contact">${k.address}<br>${k.contact}</span></div>${k.isUptd ? h`<span class="logo">Logo UPTD</span>` : h`<span class="logo blank-logo"></span>`}</div>`; };
/** Officials other than the Bupati and the Sekda sign with rank and employee number (Pasal 40). */
const signature = (title, person, rank = true) => h`<p>${title},</p><p class="space"></p><p>${person.name}${rank && person.rank ? h`<br>${person.rank}` : ""}<br>NIP ${person.nip}</p>`;
const initials = (o) => { const list = R.initialsOf(state, o); return list.length ? h`<table class="initials"><caption>Paraf hierarki</caption><tbody>${list.map((x) => h`<tr><th scope="row">${x}</th><td><span class="visually-hidden">Ruang paraf</span></td></tr>`)}</tbody></table>` : h`<span></span>`; };

/** Article 41: a code with the signer's name and office. No initials and no stamp (articles 35 and 42). */
const electronic = (d, title) => { const p = R.person(state, d.signerId); return h`<p>${title},</p><div class="esign"><span class="qr">Kode QR</span><p>${d.signature?.state === "signed" ? "Ditandatangani secara elektronik oleh" : "Belum ditandatangani"}<br><strong>${p.name}</strong><br>${p.rank}<br>NIP ${p.nip}</p></div>`; };
function dutySheet(o, d) {
  const final = R.currentRound(o).steps.find((s) => s.isFinal);
  const tasks = [o.title === o.taskText ? o.title : `${o.title}. ${o.taskText}`, `Tempat: ${o.destinations.map((x) => x.place).join("; ")}.`, `Waktu: ${formatRange(o.startsOn, o.endsOn)} (${dayCount(o.startsOn, o.endsOn)} hari).`];
  return sheet(d, h`${kop(o)}<div class="center"><h2>SURAT TUGAS</h2><p>NOMOR ${d.number.text}</p></div>
    <div class="clause"><span>Dasar</span><span>:</span><p>${o.agendaId ? `Agenda ${R.byId(state.agendas, o.agendaId).title}, ${formatRange(...o.agendaDates)}` : o.basisText}</p></div>
    <p class="center">MEMERINTAHKAN:</p>
    <div class="clause"><span>Kepada</span><span>:</span><ol>${o.members.map((m) => { const p = R.person(state, m.personId); return h`<li><dl>${[["Nama", p.name], ["Pangkat/gol", p.rank || "-"], ["NIP", p.nip], ["Jabatan", p.position]].map(([k, v]) => h`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></li>`; })}</ol></div>
    <div class="clause"><span>Untuk</span><span>:</span><ol>${tasks.map((x) => h`<li>${x}</li>`)}</ol></div>
    <div class="foot">${d.mode === "ssk_sign" ? h`<span></span>` : initials(o)}<div class="signature"><p>Kota Contoh, ${formatDate(d.datedOn)}</p>${d.mode === "ssk_sign" ? electronic(d, R.signatureTitle(state, final.unitId, d.signerCapacity)) : signature(R.signatureTitle(state, final.unitId, d.signerCapacity), R.person(state, d.signerId))}</div></div>`, "Surat Tugas");
}

function travelFront(o, d, template) {
  const p = R.person(state, d.memberId), issuer = R.person(state, d.signerId), own = o.costs.filter((c) => !c.memberId || c.memberId === d.memberId), lines = (...items) => h`<ol type="a">${items.map((x) => h`<li>${x}</li>`)}</ol>`;
  const st = o.documents.find((x) => x.type === "st");
  const rows = [[template.signerTitle, issuer.name], ["Nama/NIP pegawai yang melaksanakan perjalanan dinas", h`${p.name}<br>NIP ${p.nip}`],
    [lines("Pangkat dan golongan", "Jabatan/instansi", "Tingkat biaya perjalanan dinas"), lines(p.rank || "-", `${p.position}, ${unitName(R.institutionOf(state, p.unitId))}`, p.travelClass ?? "C")],
    ["Maksud perjalanan dinas", o.title], ["Alat angkut yang dipergunakan", o.transportMode], [lines("Tempat berangkat", "Tempat tujuan"), lines(o.departFrom, o.destinations.map((x) => x.place).join("; "))],
    [lines("Lamanya perjalanan dinas", "Tanggal berangkat", "Tanggal harus kembali/tiba di tempat baru *)"), lines(`${dayCount(o.startsOn, o.endsOn)} hari`, formatDate(o.startsOn), formatDate(o.endsOn))]];
  const row = ([label, value], i) => h`<tr><td class="no">${i}</td><th scope="row">${label}</th><td colspan="2">${value}</td></tr>`;
  return sheet(d, h`${kop(o)}<dl class="codes"><div><dt>Lembar ke</dt><dd>....................</dd></div><div><dt>Kode No.</dt><dd>....................</dd></div><div><dt>Nomor</dt><dd>${d.number.text}</dd></div></dl>
    <h2 class="center under">SURAT PERJALANAN DINAS (SPD)</h2>
    <table class="spd-form"><tbody>${rows.map((r, i) => row(r, i + 1))}
      <tr><td class="no" rowspan="2">8</td><th scope="col">Pengikut: nama</th><th scope="col">Tanggal lahir</th><th scope="col">Keterangan</th></tr><tr><td>1. -</td><td>-</td><td>-</td></tr>
      ${row([h`Pembebanan anggaran${lines(...template.budgetLabels)}`, h`<br>${lines(unitName(R.institutionOf(state, o.unitId)), [...new Set(own.map((c) => c.fund))].join(", ") || "-")}`], 9)}${row(["Keterangan lain-lain", `Surat Tugas Nomor ${st.number.text}`], 10)}</tbody></table>
    <p class="small">*) coret yang tidak perlu</p>
    <div class="foot">${initials(o)}<div class="signature"><p>Dikeluarkan di Kota Contoh<br>Tanggal ${formatDate(d.datedOn)}</p>${signature(`${d.signerCapacity === "definitive" ? "" : `${R.CAPACITIES[d.signerCapacity]}. `}${template.signerTitle}`, issuer, false)}</div></div>`, "SPD halaman depan");
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI"];
/** The places are printed; dates and names are left for the officials who certify arrival and departure by hand. */
function travelBack(o, d, template) {
  const stops = [o.departFrom, ...o.destinations.map((x) => x.place)], blank = "....................";
  const leg = (rows) => h`<dl>${rows.map(([k, v]) => h`<div><dt>${k}</dt><dd>${v ?? blank}</dd></div>`)}</dl><p class="space"></p><p>(..............................)<br>NIP</p>`;
  return sheet(d, h`<div class="legs">${ROMAN.map((no, i) => h`<div>${i === 0 ? "" : h`<strong>${no}.</strong>${leg([["Tiba di", i < stops.length ? stops[i] : i === stops.length ? stops[0] : null], ["Pada tanggal"], ["Kepala"]])}`}</div>
      <div>${i === 0 ? h`<strong>I.</strong>` : ""}${leg([[i === 0 ? "Berangkat dari (tempat kedudukan)" : "Berangkat dari", i < stops.length ? stops[i] : null], ["Ke", i < stops.length ? stops[i + 1] ?? stops[0] : null], ["Pada tanggal"], ["Kepala"]])}</div>`)}</div>
    <div class="legs-foot"><p><strong>VII.</strong> Catatan lain-lain</p><p class="space"></p>
    <p><strong>VIII.</strong> PERHATIAN: ${template.signerTitle === "Pejabat Pembuat Komitmen" ? "PPK" : "PA/KPA"} yang menerbitkan SPD, pegawai yang melakukan perjalanan dinas, para pejabat yang mengesahkan tanggal berangkat/tiba, serta bendahara pengeluaran bertanggung jawab berdasarkan peraturan-peraturan keuangan negara apabila negara menderita rugi akibat kesalahan, kelalaian, dan kealpaannya.</p></div>
    <div class="foot"><span></span><div class="signature">${signature(template.signerTitle, R.person(state, d.signerId), false)}</div></div>`, "SPD halaman belakang");
}

// ------------------------------------- slice E2: BSrE signature and SRIKANDI
function signScreen(id) {
  if (!has("pejabat")) return missing();
  const rows = R.toSign(state, ui.me), o = id && R.byId(state.orders, id);
  if (!id) return h`${header("Tanda tangan elektronik", "Naskah yang menunggu tanda tangan Anda.")}${listState(rows, { empty: "Tidak ada naskah yang menunggu tanda tangan Anda", render: (items) => h`<ul class="task-list">${items.map((x) => h`<li class="card"><span class="dot info">${icon("edit")}</span><div><strong>${x.title}</strong><p>${x.code}, ${formatRange(x.startsOn, x.endsOn)}</p></div>${link("Buka", `tandatangan/${x.id}`)}</li>`)}</ul>` })}`;
  const d = o?.documents.find((x) => x.type === "st" && x.mode === "ssk_sign");
  if (!d) return missing();
  const block = R.signBlock(state, o, d, ui.me), certificate = me().certificate ?? "NOT_REGISTERED", active = certificate === "ISSUE", sent = d.signature?.state === "otp_sent";
  if (d.status === "signed" && d.signerId === ui.me) return h`${back("tandatangan", "Tanda tangan elektronik")}${header("Surat Tugas sudah ditandatangani", `${o.title}, ${d.number.text}`, link("Lihat naskah", `cetak/${o.id}/${d.id}`, "primary", "doc"))}${notice("success", "Ditandatangani dan diverifikasi", `${formatClock(d.signature.at)}. Operator surat akan mendaftarkannya di SRIKANDI.`, "check")}`;
  if (block) return h`${back("tandatangan", "Tanda tangan elektronik")}${header("Tanda tangan elektronik", o.code)}${notice("info", "Tidak dapat ditandatangani", block)}`;
  return h`${back("tandatangan", "Tanda tangan elektronik")}${header("Tandatangani Surat Tugas", `${o.title}, ${d.number.text}`)}${errorSummary()}
    ${active ? "" : notice("danger", "Sertifikat Anda belum dapat dipakai", `Keadaannya di BSrE: ${R.CERTIFICATE[certificate].toLowerCase()}. Hubungi pengelola sertifikat di Diskominfo.`)}
    <section class="card"><h2>1. Baca naskahnya</h2>${summary(o)}<div class="actions left">${link("Lihat naskah lengkap", `cetak/${o.id}/${d.id}`, "", "doc")}</div></section>
    <section class="card form"><h2>2. Minta kode</h2><p>Sertifikat ${badge(active ? [R.CERTIFICATE[certificate], "check", "success"] : [R.CERTIFICATE[certificate], "x", "danger"])}</p><p class="muted">BSrE mengirim kode sekali pakai ke e-mail dinas Anda. Jangan berikan kode itu kepada siapa pun, termasuk operator dan admin.</p>${active ? h`<div class="actions left">${button(sent ? "Kirim ulang kode" : "Minta kode OTP", "request-otp", { id: `${o.id}/${d.id}`, tone: sent ? "" : "primary", name: "send" })}</div>` : ""}${sent ? notice("info", "Simulasi", `Tidak ada e-mail yang dikirim. Pakai kode ${R.SIMULATED_OTP}.`) : ""}</section>
    ${sent ? h`<form class="card form" data-submit="sign" data-id="${o.id}/${d.id}" novalidate><h2>3. Tandatangani</h2>${input("otp", "Kode OTP", "", { hint: "Enam angka. Kode tidak disimpan.", attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="6"' })}<div class="actions left"><button class="btn primary" type="submit">Tandatangani</button></div></form>` : ""}`;
}

function archiveScreen(id) {
  if (!has("operator") && !has("admin") && !has("auditor")) return missing();
  const rows = R.archiveQueue(state), row = id && rows.find((r) => r.id === id), purpose = { issue: "Terbitkan di SRIKANDI", file: "Daftarkan sebagai arsip" };
  if (id && !row) return missing();
  if (!row) return h`${header("Antrean SRIKANDI", "Sambungan otomatis belum tersedia. Nomornya dicatat di sini setelah Anda mengerjakannya di SRIKANDI.")}
    ${listState(rows, { empty: "Semua naskah sudah tercatat", render: (items) => table(["Naskah", "Yang dikerjakan", "Lembaga"], items.map((r) => [h`<a href="#/srikandi/${r.id}">${r.order.title}</a><br><span class="muted">${r.order.code}</span>`, purpose[r.purpose], unitName(R.institutionOf(state, r.order.unitId))]), "Antrean SRIKANDI") })}
    ${state.archive.some((r) => r.number) ? h`<section class="group"><h2>Sudah tercatat</h2>${table(["Naskah", "Nomor SRIKANDI"], state.archive.filter((r) => r.number).map((r) => [R.byId(state.orders, r.orderId).title, h`<span class="mono">${r.number}</span>`]), "Naskah tercatat")}</section>` : ""}`;
  const o = row.order, f = ui.form ?? { datedOn: R.TODAY }, final = R.currentRound(o).steps.find((s) => s.isFinal);
  return h`${back("srikandi", "Antrean SRIKANDI")}${header(purpose[row.purpose], `${o.title}, ${o.code}`)}${errorSummary()}
    <section class="card"><h2>1. Salin ke SRIKANDI</h2>${facts([["Jenis naskah", "Surat Tugas"], ["Perihal", o.title], ["Isi", o.taskText], ["Sifat", "Biasa"], ["Kode klasifikasi", h`<span class="tag changed">Belum diatur</span> Tanyakan ke dinas kearsipan.`], ["Penanda tangan", R.signatureTitle(state, final.unitId, final.capacity ?? "definitive")], ["Tujuan", o.members.map((m) => nameOf(m.personId)).join("; ")], ["Waktu dan tempat", `${formatRange(o.startsOn, o.endsOn)}, ${o.destinations.map((x) => x.place).join("; ")}`]])}</section>
    ${has("operator") ? h`<form class="card form" data-submit="confirm-archive" data-id="${row.id}" novalidate><h2>2. Catat nomornya</h2>${row.purpose === "issue" ? h`<p>Isi setelah naskahnya <strong>ditandatangani</strong> di SRIKANDI.</p>` : ""}${input("externalNumber", "Nomor dari SRIKANDI", f.externalNumber)}${input("datedOn", "Tanggal naskah", f.datedOn, { type: "date" })}<div class="actions left"><button class="btn primary" type="submit">Simpan nomor</button></div></form>` : ""}`;
}

function modeScreen() {
  if (!has("admin") && !has("auditor")) return missing();
  const off = ["Belum tersambung", "x", "neutral"];
  return h`${header("Jalur naskah dan sambungan", "Cara setiap lembaga menerbitkan Surat Tugas. SPD tetap di atas kertas.")}
    ${table(["Lembaga", "Jalur", "SRIKANDI", "Dasar", "Mulai"], state.modes.map((m) => [unitName(m.unitId), badge([MODES[m.mode], m.mode === "paper" ? "print" : m.mode === "ssk_sign" ? "edit" : "send", "info"]), { none: "Tidak dipakai", manual: "Dicatat operator", api: "Otomatis" }[m.adapter], m.decree, formatDate(m.from)]), "Jalur naskah")}
    <section class="group"><h2>Sambungan</h2>${table(["Layanan", "Keadaan", "Yang dibutuhkan"], [["BSrE Esign Client Service", badge(off), "Pemasangan dan kredensial dari Diskominfo, izin BSrE, dan jawaban OD-17"], ["SRIKANDI, pencatatan manual", badge(["Siap", "check", "success"]), "Akun SRIKANDI operator"], ["SRIKANDI, otomatis", badge(off), "Spesifikasi antarmuka dan kredensial dari ANRI"]], "Sambungan")}</section>
    ${notice("info", "Ini simulasi", "Prototipe menganggap BSrE tersambung untuk puskesmas supaya alurnya dapat dicoba.")}`;
}

/** UI-19: the only page without an account. It says nothing about who travels, where or why. */
function verifyScreen(code) {
  const v = R.verifyPublic(state, code);
  if (!v) return h`${header("Keaslian dokumen")}${notice("warning", "Tidak ditemukan", "Kode tidak dikenal. Pindai ulang dari naskah aslinya, atau hubungi dinas kesehatan.")}`;
  return h`${header("Keaslian dokumen", "Dinas Kesehatan Contoh")}${v.state === "valid" ? notice("success", "Sah", "Naskah ini diterbitkan dan ditandatangani secara elektronik.", "check") : notice("danger", "Dicabut", "Naskah ini pernah sah, tetapi sudah dicabut. Jangan dipakai.", "x")}
    <section class="card">${facts([["Jenis", LONG[v.documentType]], ["Nomor", h`<span class="mono">${v.number}</span>`], ["Tanggal", formatDate(v.datedOn)], ["Penanda tangan", v.signerTitle]])}<p class="muted">Cocokkan nomor dan tanggalnya dengan naskah yang Anda pegang. Halaman ini tidak menampilkan nama pelaksana.</p></section>`;
}

const unitTree = (parentId) => { const below = state.units.filter((u) => u.parentId === parentId); return below.length ? h`<ul class="org">${below.map((u) => h`<li><strong>${u.name}</strong> <span class="muted">${R.KINDS[u.kind].name}${u.areas ? `, melayani ${u.areas.map(regionName).join(" dan ")}` : ""}</span>${unitTree(u.id)}</li>`)}</ul>` : ""; };
function officeScreen() {
  const admin = has("admin");
  return h`${header("Unit dan pejabat", "Wewenang menyetujui mengikuti daftar ini pada tanggal keputusan.", admin ? link("Tetapkan pejabat", "pejabat-baru", "primary", "plus") : "")}
    <section class="card"><h2>Susunan</h2>${unitTree(null)}</section>
    ${state.units.filter((u) => state.holders.some((x) => x.unitId === u.id)).map((u) => h`<section class="group"><h2>${u.name} <span class="muted">${u.code}</span></h2>${table(["Jabatan", "Pejabat", "Masa berlaku", "Dasar"], state.holders.filter((x) => x.unitId === u.id).map((x) => [office(x), h`${nameOf(x.personId)}<br><span class="muted">${R.CAPACITIES[x.capacity]}${x.revoked ? ", diakhiri" : x.from > R.TODAY ? ", belum mulai" : ""}</span>`, `${formatDate(x.from)} sampai ${x.to ? formatDate(x.to) : "seterusnya"}`, x.decree]), `Pejabat ${u.name}`)}</section>`)}`;
}
function holderForm() {
  const f = ui.form ?? { slot: "BA/unit_head", capacity: "acting_absent", from: R.TODAY };
  const slots = state.holders.filter((x, i, all) => all.findIndex((y) => y.unitId === x.unitId && y.roleKey === x.roleKey) === i).map((x) => [`${x.unitId}/${x.roleKey}`, `${office(x)}, ${unitName(x.unitId)}`]);
  if (!has("admin")) return missing();
  return h`${back("pejabat", "Unit dan pejabat")}${header("Tetapkan pejabat", "Plt untuk jabatan kosong, Plh untuk pejabat yang berhalangan sementara.")}${errorSummary()}
    <form class="card form" data-submit="assign-holder" novalidate>${select("slot", "Jabatan", slots, f.slot)}${select("capacity", "Kapasitas", [["acting_absent", "Plh, pejabat berhalangan"], ["acting_vacant", "Plt, jabatan kosong"], ["definitive", "Definitif"]], f.capacity)}
      ${select("personId", "Pegawai yang ditunjuk", [["", "Pilih pegawai"], ...state.people.filter((p) => !p.roles.includes("auditor")).map((p) => [p.id, `${p.name}, ${p.position}`])], f.personId ?? "")}${input("decree", "Nomor keputusan atau surat perintah", f.decree)}
      <div class="pair">${input("from", "Mulai", f.from, { type: "date" })}${input("to", "Sampai", f.to, { type: "date", hint: "Wajib untuk Plt dan Plh." })}</div><div class="actions left"><button class="btn primary" type="submit">Tetapkan</button>${link("Batal", "pejabat")}</div></form>`;
}
const POLICY_OFFICE = { dinas: { final_approver: "Kepala dinas" }, puskesmas: { unit_head: "Penanggung jawab klaster, pustu, atau poskesdes", final_approver: "Kepala puskesmas" }, rumah_sakit: { unit_head: "Kepala seksi", finance_verifier: "Kepala subbagian tata usaha, pejabat keuangan", final_approver: "Direktur" }, uptd: { admin_head: "Kepala subbagian tata usaha", final_approver: "Kepala UPTD" } };
function policyScreen() {
  return h`${header("Alur persetujuan", "Surat Tugas yang sedang berjalan tetap memakai versi saat diajukan.")}<div class="cards">${state.policies.map((p) => h`<section class="card"><h2>${R.LEVELS[p.orgLevel]}, versi ${p.version}</h2><p>${badge(p.status === "published" ? ["Berlaku", "check", "success"] : ["Draf", "edit", "neutral"])} <span class="muted">mulai ${formatDate(p.effectiveFrom)}</span></p>
    <ol class="numbered">${p.steps.map((s) => h`<li>${POLICY_OFFICE[p.orgLevel]?.[s.roleKey] ?? R.STEP_ROLES[s.roleKey]}${s.condition === "has_cost" ? h` <span class="muted">hanya bila berbiaya</span>` : s.condition === "from_subunit" ? h` <span class="muted">hanya bila dari subunit</span>` : ""}${s.isFinal ? h` <span class="tag">Wajib, langkah akhir</span>` : ""} <span class="muted">Batas tunggu: ${s.maxWaitWorkDays ?? R.DEFAULT_WAIT_WORK_DAYS} hari kerja</span></li>`)}</ol>${p.status === "draft" && has("admin") ? h`<p class="muted">Disusun ${nameOf(p.createdBy)}. Penyusun tidak dapat menerbitkannya sendiri.</p><div class="actions left">${button("Terbitkan versi ini", "publish-policy", { id: p.id, tone: "primary" })}</div>` : ""}</section>`)}</div>`;
}
const templateScreen = () => h`${header("Templat naskah", "Dokumen yang sudah terbit tetap memakai versinya.")}${notice("info", "Dua bentuk SPD", "Perbup 7/2025 menyebut Pejabat Pembuat Komitmen sebagai penerbit SPD, sedangkan Perbup 2/2024 menyebut Pengguna Anggaran atau kuasanya. Yang berlaku sekarang mengikuti Perbup 7/2025 sampai dinas memutuskan.")}
  ${table(["Templat", "Versi", "Status", "Dasar", "Penanda tangan"], state.templates.map((t) => [LONG[t.type], String(t.version), badge(t.status === "published" ? ["Berlaku", "check", "success"] : ["Draf", "edit", "neutral"]), t.basis, t.signerTitle ?? "Kepala lembaga"]), "Templat naskah")}`;
const missing = () => h`<div class="card blank">${icon("search")}<h1 tabindex="-1">Data tidak ditemukan</h1><p>Mungkin sudah dihapus, atau berada di luar cakupan Anda.</p>${link(has("mitra") ? "Ke halaman utama" : "Ke beranda", homeOf())}</div>`;
const back = (to, label) => h`<a class="back" href="#/${to}">${icon("back")}${label}</a>`;

// ------------------------------------------------------------ guest book
const STATUS_VISIT = { onsite: ["Di lokasi", "clock", "info"], done: ["Selesai", "check", "success"], unrecorded: ["Pulang tidak tercatat", "alert", "warning"], cancelled: ["Dibatalkan", "x", "neutral"] };
const CHANNEL = { staff: "Petugas", qr: "QR" };
const dayLabel = (iso) => `${DAYS[(new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7]}, ${formatDate(iso)}`;
const pointOf = (id) => R.pointOf(state, id);
const hostName = (v) => v.hostId ? nameOf(v.hostId) : v.hostText || "-";
/** Who may open the guest book at all. Partners never reach it: the partner shell answers them first. */
const deskAccess = () => has("petugas_tamu") || has("pejabat") || has("admin") || has("auditor");
/** Points in scope: the front desk's own points; the auditor all; the admin and the secretary's circle their institution; other officials their own unit and below. */
const deskScope = (point) => has("auditor") || (has("petugas_tamu") ? me().points.includes(point.id) : has("admin") || ["J2", "J3", "J4"].includes(ui.me) ? R.institutionOf(state, point.unitId) === R.institutionOf(state, me().unitId) : under(point.unitId, me().unitId));
const deskPoints = () => deskAccess() ? state.points.filter(deskScope) : [];
const deskVisits = () => state.visits.filter((v) => deskScope(pointOf(v.pointId)));
/** The full phone number and the signature are for the front desk and the auditor only. Lists show the mask to everyone. */
const seesPrivate = () => has("petugas_tamu") || has("auditor");
const signatureSvg = (strokes, label) => new Html(`<svg class="sign-img" viewBox="0 0 600 200" role="img" aria-label="${label}">${strokes.map((s) => s.length === 1 ? `<circle cx="${Number(s[0][0]) | 0}" cy="${Number(s[0][1]) | 0}" r="2" fill="currentColor"/>` : `<polyline points="${s.map((p) => `${Number(p[0]) | 0},${Number(p[1]) | 0}`).join(" ")}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join("")}</svg>`);
/** A stand-in portrait: the prototype opens no camera and holds no real photo. Drawn from fixed shapes only. */
const photoSvg = (label) => new Html(`<svg class="photo-img" viewBox="0 0 150 200" role="img" aria-label="${label}"><rect width="150" height="200" fill="#e5e7eb"/><circle cx="75" cy="78" r="30" fill="#6b7280"/><path d="M20 200c0-42 24-68 55-68s55 26 55 68z" fill="#6b7280"/><text x="75" y="22" text-anchor="middle" font-size="12" font-weight="700" fill="#1f2937">FOTO CONTOH</text></svg>`);
/** Who may open a guest photo: the front desk, the auditor, and the employee the guest came to see. Nobody else, whatever else they may read. */
const seesPhoto = (v) => has("petugas_tamu") || has("auditor") || v.hostId === ui.me;
const photoCell = (v) => {
  if (v.photo?.deleted) return "Foto sudah dihapus sesuai masa simpan. Jumlah harinya belum ditetapkan pemilik; ini contoh tampilan.";
  if (!seesPhoto(v)) return "Ada. Hanya terlihat oleh petugas tamu, auditor, dan pegawai yang dituju.";
  return ui.photoOpen[v.id] ? h`${photoSvg(`Foto ${v.name}`)}<p class="hint">Pembukaan foto ini dicatat di jejak audit. Jangan memotret atau membagikan layar ini.</p>` : button("Lihat foto", "photo-open", { id: v.id, name: "users" });
};
const checkbox = (id, label, checked, { hint, attrs = "" } = {}) => h`<div class="field ${ui.errors[id] ? "invalid" : ""}"><label class="check"><input type="checkbox" id="${id}" name="${id}"${checked ? h` checked` : ""}${hint ? h` aria-describedby="${id}-hint"` : ""}${ui.errors[id] ? new Html(' aria-invalid="true"') : ""} ${new Html(attrs)}>${label}</label>${hint ? h`<p class="hint" id="${id}-hint">${hint}</p>` : ""}${ui.errors[id] ? h`<p class="error" id="${id}-error">${icon("alert")}${ui.errors[id]}</p>` : ""}</div>`;
const guestUrl = (point) => `https://ssk.dinkes.top/tamu/${point.token}`;
/** A scannable QR code that holds the point's guest address. The SVG is built from numbers and an escaped label only. */
const qrBox = (point) => h`<div class="qr-code">${new Html(qrSvg(qrMatrix(guestUrl(point)), `Kode QR menuju buku tamu ${point.name}`))}</div>`;
const visitValues = (form) => { const data = new FormData(form); return { ...Object.fromEntries(data), consent: data.has("consent"), delegated: data.has("delegated") }; };
const deskTime = () => R.deskClock(state).replace(".", ":");

/** The signature pad: pointer events draw strokes, kept in ui.sign so that a re-render never loses them. */
const signPad = (point, staff, f) => h`<fieldset id="signature" tabindex="-1" class="${ui.errors.signature ? "invalid" : ""}"><legend>Tanda tangan${point.signatureRequired ? "" : " (opsional)"}</legend>
  <p class="hint" id="signature-hint">Gambar dengan jari atau penunjuk di kotak putih. Tanda tangan hanya dipakai untuk catatan kunjungan ini.</p>
  <canvas class="sign-pad" width="600" height="200" role="img" aria-label="Kotak tanda tangan" aria-describedby="signature-hint"></canvas>
  <div class="actions left">${button("Hapus tanda tangan", "clear-sign")}</div>
  ${staff ? checkbox("delegated", "Tanda tangan diwakili petugas", f.delegated, { hint: "Untuk tamu yang tidak dapat menggambar, atau bila petugas memakai papan tombol." }) : ""}
  ${ui.errors.signature ? h`<p class="error" id="signature-error">${icon("alert")}${ui.errors.signature}</p>` : ""}</fieldset>`;

/** The photo step. The prototype opens no camera: Ambil foto puts a stand-in portrait, and the second button simulates a camera that cannot be used. */
const photoField = (staff) => h`<fieldset id="photo" tabindex="-1" class="${ui.errors.photo ? "invalid" : ""}"><legend>${staff ? "Foto tamu" : "Foto diri Anda"}</legend>
  <p class="hint" id="photo-hint">${staff ? "Wajib untuk setiap tamu. Arahkan kamera perangkat ke tamu, satu orang saja, lalu ambil foto. Foto hanya dilihat petugas tamu, auditor, dan pegawai yang dituju." : "Wajib. Ambil foto wajah Anda dengan kamera ponsel, satu orang saja. Foto hanya dilihat petugas, auditor, dan pegawai yang Anda tuju."} Prototipe tidak membuka kamera: tombol di bawah memasang gambar contoh.</p>
  ${ui.photo.taken ? h`<div class="photo-row">${photoSvg(staff ? "Foto tamu yang baru diambil (contoh)" : "Foto diri Anda yang baru diambil (contoh)")}<div class="actions left">${button("Ambil ulang foto", "photo-take", { name: "edit" })}</div></div>`
    : h`<div class="actions left">${button("Ambil foto", "photo-take", { tone: "primary", name: "users" })}${button("Kamera tidak dapat dipakai (simulasi)", "photo-denied")}</div>`}
  ${ui.errors.photo ? h`<p class="error" id="photo-error">${icon("alert")}${ui.errors.photo}</p>` : ""}</fieldset>`;

/** The fields of one visit, shared by the staff form and the QR form. */
function visitFields(point, f, staff) {
  const units = R.visitUnits(state, point), unitId = f.unitId || point.unitId, live = 'data-change="visit-form"';
  const hosts = state.people.filter((p) => p.unitId === unitId && !p.roles.includes("auditor"));
  return h`${staff ? input("arrivedAt", "Waktu datang", f.arrivedAt ?? deskTime(), { type: "time" }) : ""}
    ${input("name", "Nama tamu", f.name, { attrs: 'autocomplete="name"' })}${input("org", "Instansi atau asal", f.org)}${input("position", "Jabatan", f.position, { optional: true })}
    ${input("phone", "Nomor HP atau WA", f.phone, { type: "tel", hint: "Dimulai 08 atau +628. Hanya dipakai untuk catatan kunjungan ini.", attrs: 'inputmode="tel" autocomplete="tel"' })}
    ${select("kind", "Jenis keperluan", [["", "Pilih jenis keperluan"], ...R.VISIT_KINDS.map((k) => [k, k])], f.kind ?? "")}${textarea("purpose", "Keperluan atau kegiatan", f.purpose)}
    ${select("unitId", "Unit yang dikunjungi", units.map((u) => [u.id, u.name]), unitId, { attrs: live })}
    ${staff ? h`${select("hostId", "Pejabat atau pegawai yang dituju", [["", "Tidak ada di daftar, tulis sendiri"], ...hosts.map((p) => [p.id, `${p.name}, ${p.position}`])], f.hostId ?? "", { attrs: live })}
    ${f.hostId ? "" : input("hostText", "Nama yang dituju", f.hostText, { hint: "Tulis \"Belum tahu\" bila tamu tidak tahu siapa yang akan ditemui." })}` : input("hostText", "Pejabat atau pegawai yang dituju", f.hostText, { hint: "Tulis nama atau jabatannya, atau \"Belum tahu\". Daftar pegawai tidak ditampilkan kepada tamu." })}
    ${point.askHeadcount ? input("headcount", "Jumlah orang", f.headcount ?? "1", { type: "number", attrs: 'min="1" max="99" inputmode="numeric"' }) : ""}
    ${point.askIdType ? select("idType", "Jenis identitas yang diperlihatkan", [["", "Pilih jenis identitas"], ...R.ID_TYPES.map((t) => [t, t])], f.idType ?? "", { hint: "Hanya jenisnya yang dicatat. Nomor identitas tidak pernah diminta." }) : ""}
    ${photoField(staff)}
    ${signPad(point, staff, f)}
    ${notice("info", "Privasi", "Nomor HP/WA, tanda tangan, dan foto hanya dipakai untuk catatan kunjungan ini. Foto dihapus lebih dulu daripada data lain, dan hanya petugas tamu, auditor, serta pegawai yang dituju yang dapat melihatnya.", "check")}
    ${checkbox("consent", staff ? "Tamu setuju datanya dicatat sebagai catatan kunjungan" : "Saya setuju data saya dicatat sebagai catatan kunjungan", f.consent)}`;
}

const deskFilters = (points) => h`<div class="filters">${select("filterPoint", "Titik", [["", "Semua titik"], ...points.map((p) => [p.id, p.name])], ui.desk.point, { attrs: 'data-change="desk-filter" data-key="point"' })}
  ${select("filterStatus", "Status", [["", "Semua status"], ...Object.entries(STATUS_VISIT).map(([k, v]) => [k, v[0]])], ui.desk.status, { attrs: 'data-change="desk-filter" data-key="status"' })}</div>`;

/** T1: today's visits in the user's scope. */
function deskScreen() {
  if (!deskAccess()) return missing();
  const points = deskPoints(), write = has("petugas_tamu");
  const rows = deskVisits().filter((v) => v.date === R.TODAY && (!ui.desk.point || v.pointId === ui.desk.point) && (!ui.desk.status || v.status === ui.desk.status) && matches(v.name, v.org)).sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt));
  const out = (v) => v.status === "onsite" && write ? h`<button type="button" class="btn" data-do="visit-out" data-id="${v.id}" aria-label="Catat pulang ${v.name}">Pulang</button>` : "";
  return h`${header("Buku tamu", `Kunjungan hari ini, ${formatDate(R.TODAY)}. Nomor telepon disamarkan di daftar.`, h`${link("Rekap dan cetak", "rekap-tamu", "", "print")}${write ? link("Catat tamu", "buku-tamu-baru", "primary", "plus") : ""}`)}
    <div class="toolbar">${searchBox("Cari nama atau instansi")}${deskFilters(points)}</div>
    ${listState(rows, { empty: "Belum ada tamu hari ini", emptyAction: write ? link("Catat tamu", "buku-tamu-baru", "primary", "plus") : "", render: (items) => table(["No.", "Waktu", "Tamu", "Yang dituju", "Titik", "Status", "Aksi"], items.map((v) => [String(v.no), `${v.arrivedAt}${v.leftAt ? ` sampai ${v.leftAt}` : ""}`, h`<a href="#/buku-tamu/${v.id}">${v.name}</a><br><span class="muted">${v.org}, ${R.maskPhone(v.phone)}</span>`, hostName(v), pointOf(v.pointId).name, badge(STATUS_VISIT[v.status]), out(v)]), "Daftar tamu hari ini") })}`;
}

/** T4: the front desk records a guest who stands at the counter. */
function deskNew() {
  if (!has("petugas_tamu")) return missing();
  const points = deskPoints(), f = ui.form ?? {};
  if (!points.length) return missing();
  const point = points.find((p) => p.id === f.pointId) ?? points[0];
  return h`${back("buku-tamu", "Buku tamu")}${header("Catat tamu", "Isi seperti buku tamu kertas. Satu tamu satu catatan.")}${errorSummary()}
    <form class="card form" data-submit="visit-staff" novalidate>${select("pointId", "Titik buku tamu", points.map((p) => [p.id, p.name]), point.id, { attrs: 'data-change="visit-form"' })}${visitFields(point, f, true)}
      <div class="actions left"><button class="btn primary" type="submit">Simpan catatan tamu</button>${link("Batal", "buku-tamu")}</div></form>`;
}

function deskDetail(id) {
  const v = R.byId(state.visits, id), point = v && pointOf(v.pointId);
  if (!v || !deskAccess() || !deskScope(point)) return missing();
  const write = has("petugas_tamu") && v.status !== "cancelled", priv = seesPrivate(), views = state.photoViews.filter((e) => e.visitId === v.id);
  const signature = !priv ? (v.strokes.length || v.delegated ? "Tersimpan. Hanya terlihat oleh petugas tamu dan auditor." : "Tidak ada") : v.strokes.length ? signatureSvg(v.strokes, `Tanda tangan ${v.name}`) : v.delegated ? "Diwakili petugas" : "Tidak ada";
  return h`${back("buku-tamu", "Buku tamu")}${header(v.name, h`Nomor ${v.no}, ${point.name} ${badge(STATUS_VISIT[v.status])}`, v.status === "onsite" && has("petugas_tamu") ? button("Catat pulang", "visit-out", { id: v.id, tone: "primary", name: "check" }) : "")}
    ${v.status === "cancelled" ? notice("danger", "Dibatalkan", v.reason, "x") : v.status === "unrecorded" ? notice("warning", "Pulang tidak tercatat", "Tamu tidak tercatat pulang. Petugas dapat mengoreksi waktu pulang bila diketahui.", "alert") : ""}
    <div class="columns"><section class="card"><h2>Catatan kunjungan</h2>${facts([["Hari/Tanggal", dayLabel(v.date)], ["Waktu datang", `${v.arrivedAt} WIB`], ["Waktu pulang", v.leftAt ? `${v.leftAt} WIB` : "Belum dicatat"], ["Nama tamu", v.name], ["Instansi/Asal", v.org], ["Jabatan", v.position || "-"],
      ["Nomor HP/WA", priv ? R.formatPhone(v.phone) : R.maskPhone(v.phone)], ["Keperluan/Kegiatan", v.purpose], ["Jenis keperluan", v.kind], ["Unit yang dikunjungi", unitName(v.unitId)], ["Pejabat/Pegawai yang dituju", hostName(v)],
      v.headcount && ["Jumlah orang", String(v.headcount)], v.idType && ["Identitas diperlihatkan", `${v.idType} (jenisnya saja)`], ["Tanda tangan", signature], ["Foto tamu", photoCell(v)], ["Persetujuan privasi", "Diberikan"], ["Saluran", CHANNEL[v.channel]], ["Status", badge(STATUS_VISIT[v.status])]])}
      ${write ? h`<div class="actions left">${link("Koreksi", `buku-tamu/${v.id}/koreksi`, "", "edit")}${button("Batalkan kunjungan", "visit-cancel", { id: v.id, tone: "quiet-danger" })}</div>` : ""}</section>
    <section class="card"><h2>Riwayat perubahan</h2><ol class="timeline">${[...v.history].reverse().map((e) => h`<li><time>${e.at} WIB</time><div><strong>${e.summary}</strong> oleh ${e.who}${e.reason ? h`<blockquote>${e.reason}</blockquote>` : ""}</div></li>`)}</ol>
      ${priv ? h`<h2>Pembukaan foto</h2>${views.length ? h`<ol class="timeline">${[...views].reverse().map((e) => h`<li><time>${e.at} WIB</time><div><strong>Foto dibuka</strong> oleh ${e.who}</div></li>`)}</ol>` : h`<p class="muted">Belum ada yang membuka foto ini sejak prototipe dimuat. Setiap pembukaan tercatat di sini.</p>`}` : ""}</section></div>`;
}

function deskCorrect(id) {
  const v = R.byId(state.visits, id), point = v && pointOf(v.pointId);
  if (!v || !has("petugas_tamu") || !deskScope(point) || v.status === "cancelled") return missing();
  const f = ui.form ?? { name: v.name, org: v.org, position: v.position, phone: v.phone, purpose: v.purpose, leftAt: v.leftAt ? v.leftAt.replace(".", ":") : "" };
  return h`${back(`buku-tamu/${v.id}`, v.name)}${header("Koreksi catatan tamu", `Nomor ${v.no}, ${point.name}. Yang diubah tercatat di riwayat beserta alasannya.`)}${errorSummary()}
    <form class="card form" data-submit="visit-correct" data-id="${v.id}" novalidate>${input("name", "Nama tamu", f.name)}${input("org", "Instansi atau asal", f.org)}${input("position", "Jabatan", f.position, { optional: true })}${input("phone", "Nomor HP atau WA", f.phone, { type: "tel", attrs: 'inputmode="tel"' })}
      ${textarea("purpose", "Keperluan atau kegiatan", f.purpose)}${input("leftAt", "Waktu pulang", f.leftAt, { type: "time", optional: true })}${textarea("reason", "Alasan koreksi", f.reason, { hint: "Paling sedikit 10 karakter. Terlihat di riwayat." })}
      <div class="actions left"><button class="btn primary" type="submit">Simpan koreksi</button>${link("Batal", `buku-tamu/${v.id}`)}</div></form>`;
}

/** T6: counts, then the printable book. */
function recapScreen(sub) {
  if (!deskAccess()) return missing();
  const points = deskPoints(), visits = deskVisits().filter((v) => !ui.desk.recap || v.pointId === ui.desk.recap);
  if (sub === "cetak") return bookPrint(visits);
  const t = R.tally(state, visits);
  const rows = (list, label, name = (x) => x) => h`<section class="card"><h2>${label}</h2><table class="inner"><thead><tr><th scope="col">Nama</th><th scope="col" class="num">Tamu</th></tr></thead><tbody>${list.map(([k, n]) => h`<tr><td>${name(k)}</td><td class="num">${n}</td></tr>`)}</tbody></table></section>`;
  return h`${back("buku-tamu", "Buku tamu")}${header("Rekap buku tamu", "Jumlah tamu menurut hari, titik, dan jenis keperluan. Kunjungan yang dibatalkan tidak dihitung.", h`${link("Cetak buku tamu", "rekap-tamu/cetak", "primary", "print")}${button("Unduh CSV (simulasi)", "csv-sim", { name: "arrow" })}`)}
    <div class="toolbar"><div class="filters">${select("filterRecap", "Titik", [["", "Semua titik"], ...points.map((p) => [p.id, p.name])], ui.desk.recap, { attrs: 'data-change="desk-filter" data-key="recap"' })}</div></div>
    <section class="card"><p class="figure"><strong>${t.total}</strong> tamu</p><p class="muted">${t.cancelled} kunjungan dibatalkan tidak dihitung.</p></section>
    <div class="columns even">${rows(t.byDay, "Menurut hari", dayLabel)}${rows(t.byPoint, "Menurut titik dan unit")}</div>${rows(t.byKind, "Menurut jenis keperluan")}`;
}
const BOOK_COLUMNS = ["No.", "Hari/Tanggal", "Waktu Datang", "Nama Tamu", "Instansi/Asal", "Jabatan", "Nomor HP/WA", "Keperluan/Kegiatan", "Pejabat/Pegawai yang Dituju", "Waktu Pulang", "Tanda Tangan"];
/** The paper book: A4 landscape, the owner's columns in the owner's order. The full phone number is printed only by the front desk. */
function bookPrint(visits) {
  const list = visits.filter((v) => v.status !== "cancelled").sort((a, b) => a.date.localeCompare(b.date) || a.pointId.localeCompare(b.pointId) || a.no - b.no), full = has("petugas_tamu"), scope = ui.desk.recap ? pointOf(ui.desk.recap).name : "Semua titik dalam cakupan Anda";
  const sign = (v) => full ? v.strokes.length ? signatureSvg(v.strokes, `Tanda tangan ${v.name}`) : v.delegated ? "Diwakili petugas" : "-" : v.strokes.length || v.delegated ? "Tersimpan" : "-";
  return h`<div class="no-print">${back("rekap-tamu", "Rekap buku tamu")}${header("Cetak buku tamu", "A4 mendatar. Kunjungan yang dibatalkan tidak dicetak.", button("Cetak", "print", { tone: "primary", name: "print" }))}
    ${notice("info", full ? "Nomor telepon dicetak lengkap" : "Nomor telepon disamarkan", (full ? "Anda mencetak sebagai petugas tamu. Simpan cetakannya di tempat yang aman." : "Hanya petugas tamu yang dapat mencetak nomor lengkap.") + " Foto tamu tidak pernah ikut tercetak.", "print")}</div>
    <article class="book-sheet" aria-label="Buku tamu"><h2>BUKU TAMU</h2><p>${scope}. Dicetak ${formatDate(R.TODAY)}.</p>
    ${table(BOOK_COLUMNS, list.map((v) => [String(v.no), dayLabel(v.date), v.arrivedAt, v.name, v.org, v.position || "-", full ? R.formatPhone(v.phone) : R.maskPhone(v.phone), v.purpose, hostName(v), v.leftAt ?? "-", sign(v)]), "Buku tamu")}</article>`;
}

/** T5: the points of the guest book, one per place. */
function pointsScreen() {
  if (!has("admin") && !has("auditor")) return missing();
  const on = ["Aktif", "check", "success"], off = ["Mati", "x", "neutral"];
  return h`${header("Titik buku tamu", "Setiap titik milik satu unit, di tingkat mana pun. QR dan isiannya diatur per titik.", has("admin") ? link("Tambah titik", "titik-tamu/baru", "primary", "plus") : "")}
    ${table(["Titik", "Unit", "Lokasi", "Keadaan", "QR", "Kata sandi"], state.points.map((p) => [h`<a href="#/titik-tamu/${p.id}">${p.name}</a>`, unitName(p.unitId), p.location, badge(p.active ? ["Aktif", "check", "success"] : ["Nonaktif", "x", "neutral"]), badge(p.qrOn ? on : off), badge(p.passwordOn ? on : off)]), "Titik buku tamu")}`;
}
const pointValues = (form) => { const data = new FormData(form), flags = ["active", "qrOn", "passwordOn", "signatureRequired", "askIdType", "askHeadcount", "notifyHost"]; return { ...Object.fromEntries(data), ...Object.fromEntries(flags.map((k) => [k, data.has(k)])) }; };
function pointForm(id) {
  if (!has("admin") && !has("auditor")) return missing();
  const isNew = id === "baru", point = isNew ? null : pointOf(id);
  if (!isNew && !point) return missing();
  if (isNew && !has("admin")) return missing();
  const base = point ?? { name: "", unitId: "DIN", location: "", active: true, qrOn: true, passwordOn: false, signatureRequired: false, askIdType: false, askHeadcount: false, notifyHost: true, hoursFrom: "", hoursTo: "" };
  if (!has("admin")) return h`${back("titik-tamu", "Titik buku tamu")}${header(point.name, unitName(point.unitId))}${notice("info", "Hanya baca", "Auditor tidak dapat mengubah pengaturan titik.", "check")}
    <section class="card"><h2>Pengaturan</h2>${facts([["Lokasi", point.location], ["Keadaan", point.active ? "Aktif" : "Nonaktif"], ["Pengisian mandiri lewat QR", point.qrOn ? "Hidup" : "Mati"], ["Kata sandi", point.passwordOn ? `Hidup, diatur pada ${formatDate(point.passwordSetAt)}` : "Mati"], ["Tanda tangan wajib", point.signatureRequired ? "Ya" : "Tidak"], ["Tanyakan jenis identitas", point.askIdType ? "Ya" : "Tidak"], ["Tanyakan jumlah orang", point.askHeadcount ? "Ya" : "Tidak"], ["Beri tahu pegawai yang dituju", point.notifyHost ? "Ya" : "Tidak"], ["Jam pengisian mandiri", point.hoursFrom ? `${point.hoursFrom} sampai ${point.hoursTo}` : "Sepanjang hari"], ["Versi QR", String(point.qrVersion)]])}</section>`;
  const f = ui.form ?? base, passwordOn = Boolean(f.passwordOn);
  return h`${back("titik-tamu", "Titik buku tamu")}${header(isNew ? "Tambah titik buku tamu" : point.name, isNew ? "Titik baru mendapat kode QR sendiri." : unitName(point.unitId))}${errorSummary()}
    <form class="card form" data-submit="save-point" data-id="${id}" novalidate>
      <fieldset><legend>Titik</legend>${input("name", "Nama titik", f.name)}${select("unitId", "Unit pemilik", state.units.map((u) => [u.id, `${u.name} (${R.KINDS[u.kind].name})`]), f.unitId)}${input("location", "Lokasi", f.location)}${checkbox("active", "Titik aktif", f.active)}</fieldset>
      <fieldset><legend>Pengisian mandiri lewat QR</legend>${checkbox("qrOn", "Pengisian mandiri lewat QR", f.qrOn, { hint: "Bila mati, tamu hanya dicatat oleh petugas." })}
        <div class="pair">${input("hoursFrom", "Jam mulai", f.hoursFrom, { type: "time", optional: true })}${input("hoursTo", "Jam selesai", f.hoursTo, { type: "time", optional: true, hint: "Kosongkan keduanya untuk sepanjang hari." })}</div>
        ${checkbox("passwordOn", "Kata sandi", passwordOn, { hint: "Tamu mengetik kata sandi titik ini sebelum formulir tampil.", attrs: 'data-change="point-form"' })}
        ${passwordOn ? h`${point?.passwordSetAt ? notice("info", `Kata sandi diatur pada ${formatDate(point.passwordSetAt)}`, "Kata sandi tidak ditampilkan lagi. Isi kolom di bawah hanya untuk menggantinya.", "check") : ""}${input("newPassword", point?.passwordDigest ? "Kata sandi baru" : "Kata sandi", "", { type: "password", optional: Boolean(point?.passwordDigest), hint: "Paling sedikit 8 karakter. Tidak ditampilkan lagi setelah disimpan.", attrs: 'autocomplete="new-password"' })}` : ""}</fieldset>
      <fieldset><legend>Isian yang ditanyakan</legend>${checkbox("signatureRequired", "Tanda tangan wajib", f.signatureRequired)}${checkbox("askIdType", "Tanyakan jenis identitas", f.askIdType, { hint: "Hanya jenisnya yang dicatat, tidak pernah nomornya." })}${checkbox("askHeadcount", "Tanyakan jumlah orang", f.askHeadcount)}</fieldset>
      <fieldset><legend>Pemberitahuan</legend>${checkbox("notifyHost", "Beri tahu pegawai yang dituju", f.notifyHost, { hint: "Kunjungan tampil di Beranda pegawai itu, tanpa nomor telepon dan tanda tangan." })}</fieldset>
      <div class="actions left"><button class="btn primary" type="submit">Simpan pengaturan</button>${link("Batal", "titik-tamu")}</div></form>
    ${point ? h`<section class="card"><h2>Kode QR</h2><div class="qr-row">${qrBox(point)}<div class="stack"><p>Alamat: <span class="mono">${guestUrl(point)}</span></p><p class="muted">Versi QR ${point.qrVersion}. Kode ini berisi alamat di atas. Di prototipe tokennya contoh, sehingga alamat itu belum membuka buku tamu.</p>
      <div class="actions left">${link("Cetak poster QR", `titik-tamu/${point.id}/poster`, "", "print")}${button("Ganti QR", "rotate-qr", { id: point.id, tone: "quiet-danger" })}</div></div></div></section>` : ""}`;
}
function posterScreen(id) {
  const point = pointOf(id);
  if (!point || (!has("admin") && !has("auditor"))) return missing();
  return h`<div class="no-print">${back(`titik-tamu/${point.id}`, point.name)}${header("Poster QR", `${point.name}, versi QR ${point.qrVersion}.`, button("Cetak", "print", { tone: "primary", name: "print" }))}
    ${point.qrOn && point.active ? "" : notice("warning", "Pengisian mandiri sedang mati", "Poster ini belum berguna sampai titik aktif dan QR dihidupkan.")}</div>
    <article class="paper poster" aria-label="Poster QR buku tamu"><h2>BUKU TAMU</h2><p class="poster-name">${point.name}</p><p>${unitName(point.unitId)}</p>${qrBox(point)}<p>Pindai kode ini untuk mengisi buku tamu.</p><p class="mono">${guestUrl(point)}</p><p class="small">Bila diminta kata sandi, tanyakan kepada petugas. Versi QR ${point.qrVersion}.</p></article>`;
}

/** The guest's page: no account, no navigation. It says only what the guest needs. */
function guestScreen(token) {
  if (ui.guest.token !== token) ui.guest = { token };
  const point = R.pointByToken(state, token), head = (title, lead) => h`<header class="page-head"><div><h1 tabindex="-1">${title}</h1>${lead ? h`<p>${lead}</p>` : ""}</div></header>`;
  if (!point) return h`${head("Buku tamu")}${notice("warning", "Kode QR tidak dikenal", "Kode ini tidak dikenal atau sudah diganti. Silakan menemui petugas.")}`;
  const closed = R.guestBlock(state, point);
  if (closed) return h`${head("Buku tamu", point.name)}${notice("warning", "Buku tamu ditutup", closed)}`;
  const visit = ui.guest.visitId && R.byId(state.visits, ui.guest.visitId);
  if (visit) return h`${head(`Terima kasih, ${visit.name}.`, point.name)}<section class="card"><p>Nomor kunjungan <strong>${visit.no}</strong>. Sebutkan nomor ini kepada petugas bila diminta.</p>
    ${visit.leftAt ? notice("success", "Waktu pulang tercatat", `Pukul ${visit.leftAt} WIB. Hati-hati di jalan.`, "check") : h`<p class="muted">Saat pulang, tekan tombol di bawah supaya waktu pulang Anda tercatat.</p><div class="actions left">${button("Saya sudah pulang", "guest-leave", { tone: "primary", name: "check" })}</div>`}</section>`;
  if (point.passwordOn && !ui.guest.unlocked) {
    if (R.guestLocked(state, point)) return h`${head("Buku tamu", point.name)}${notice("danger", "Dikunci", "Terlalu banyak percobaan. Coba lagi nanti atau temui petugas.", "x")}<p class="muted">Batas ${R.GUEST_MAX_TRIES} percobaan adalah nilai simulasi.</p>`;
    return h`${head("Buku tamu", point.name)}${errorSummary()}<form class="card form" data-submit="guest-password" novalidate>${input("guestPassword", "Kata sandi buku tamu", "", { type: "password", hint: "Tanyakan kepada petugas bila belum tahu.", attrs: 'autocomplete="off"' })}<div class="actions left"><button class="btn primary" type="submit">Lanjut</button></div></form>`;
  }
  const f = ui.form ?? {};
  return h`${head("Buku tamu", `${point.name}. ${point.location}.`)}${errorSummary()}<form class="card form" data-submit="visit-guest" novalidate>${visitFields(point, { ...f, unitId: f.unitId || point.unitId }, false)}<div class="actions left"><button class="btn primary" type="submit">Kirim</button></div></form>`;
}

const signPaint = (pad) => {
  const g = pad.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, pad.width, pad.height); g.strokeStyle = "#111"; g.fillStyle = "#111"; g.lineWidth = 3; g.lineCap = "round"; g.lineJoin = "round";
  for (const stroke of ui.sign) { if (stroke.length === 1) { g.beginPath(); g.arc(stroke[0][0], stroke[0][1], 1.5, 0, 7); g.fill(); continue; } g.beginPath(); stroke.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
};
const padPoint = (pad, event) => { const box = pad.getBoundingClientRect(); return [Math.round((event.clientX - box.left) * pad.width / box.width), Math.round((event.clientY - box.top) * pad.height / box.height)]; };
const padData = () => ui.sign.length ? document.querySelector("canvas.sign-pad")?.toDataURL("image/png") ?? null : null;

// -------------------------------------------------------------------- shell
const MENU = [["beranda", "Beranda", "home", () => true], ["agenda", "Agenda", "calendar", () => true], ["st", "Surat Tugas", "doc", () => true], ["persetujuan", "Persetujuan", "inbox", () => has("pejabat")], ["tandatangan", "Tanda tangan", "edit", () => has("pejabat")], ["dokumen", "Dokumen", "print", () => true], ["buku-tamu", "Buku tamu", "book", () => deskAccess()],
  ["srikandi", "Antrean SRIKANDI", "send", () => has("operator") || has("admin") || has("auditor")], ["pejabat", "Unit dan pejabat", "users", () => has("admin") || has("auditor") || has("pejabat")], ["alur", "Alur persetujuan", "flow", () => has("admin") || has("auditor") || has("pejabat")], ["templat", "Templat naskah", "template", () => has("admin") || has("auditor") || has("operator")], ["jalur", "Jalur naskah", "flow", () => has("admin") || has("auditor")], ["mitra", "Akses mitra", "globe", () => has("admin") || has("auditor")], ["titik-tamu", "Titik buku tamu", "qr", () => has("admin") || has("auditor")]];
/** Partners have a shell of their own: no internal entry exists in it, and no internal route answers them. */
const PARTNER_MENU = [["jadwal", "Jadwal kegiatan", "calendar", () => R.STAKEHOLDER_LEVELS[partner().level].schedule], ["rekap", "Rekap kegiatan", "template", () => R.STAKEHOLDER_LEVELS[partner().level].summary]];
const homeOf = () => has("mitra") ? (R.STAKEHOLDER_LEVELS[partner().level].schedule ? "jadwal" : "rekap") : "beranda";
const route = () => { const [name = "beranda", ...args] = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean); return { name, args }; };
const ACTIVE_MENU = { "agenda-baru": "agenda", cetak: "dokumen", "buku-nomor": "dokumen", "pejabat-baru": "pejabat", "mitra-baru": "mitra", bagikan: "agenda", "buku-tamu-baru": "buku-tamu", "rekap-tamu": "buku-tamu" };
function screen() {
  const { name, args } = route();
  if (name === "verifikasi") return verifyScreen(args[0]);
  if (name === "tamu") return guestScreen(args[0]);
  if (has("mitra")) return name === "jadwal" ? scheduleScreen(args[0]) : name === "rekap" ? summaryScreen() : missing();
  switch (name) {
    case "buku-tamu": return args[1] === "koreksi" ? deskCorrect(args[0]) : args[0] ? deskDetail(args[0]) : deskScreen();
    case "buku-tamu-baru": return deskNew();
    case "rekap-tamu": return recapScreen(args[0]);
    case "titik-tamu": return args[1] === "poster" ? posterScreen(args[0]) : args[0] ? pointForm(args[0]) : pointsScreen();
    case "bagikan": return shareForm(args[0]);
    case "tandatangan": return signScreen(args[0]);
    case "srikandi": return archiveScreen(args[0]);
    case "jalur": return modeScreen();
    case "mitra": return partnersScreen();
    case "mitra-baru": return partnerForm();
    case "beranda": return homeScreen();
    case "agenda": return args[0] ? agendaDetail(args[0]) : agendaScreen();
    case "agenda-baru": return agendaForm();
    case "st": return args[1] === "ubah" ? wizard(args[0]) : args[0] ? orderDetail(args[0]) : ordersScreen();
    case "persetujuan": return queueScreen(args[0]);
    case "dokumen": return args[0] ? documentDetail(args[0]) : documentsScreen();
    case "buku-nomor": return ledgerScreen();
    case "cetak": return printScreen(args[0], args[1]);
    case "pejabat": return officeScreen();
    case "pejabat-baru": return holderForm();
    case "alur": return policyScreen();
    case "templat": return templateScreen();
    default: return missing();
  }
}
const protoBar = () => h`<a class="skip" href="#main" data-do="focus" data-id="main">Langsung ke isi</a>
    <div class="proto no-print" role="region" aria-label="Kendali prototipe"><strong>Prototipe</strong><span class="wide-only">Data contoh. Hilang saat halaman dimuat ulang.</span>
      <label>Lihat sebagai <select data-change="persona">${PERSONAS.map(([group, list]) => h`<optgroup label="${group}">${list.map(([id, label]) => h`<option value="${id}"${id === ui.me ? h` selected` : ""}>${label}</option>`)}</optgroup>`)}</select></label>
      <label>Keadaan <select data-change="view">${[["normal", "Normal"], ["loading", "Memuat"], ["error", "Gagal"]].map(([v, t]) => h`<option value="${v}"${v === ui.view ? h` selected` : ""}>${t}</option>`)}</select></label>${button("Ulangi dari awal", "reset")}</div>`;
function render({ focus } = {}) {
  const current = ACTIVE_MENU[route().name] ?? route().name, count = has("pejabat") ? queue().length : 0;
  document.documentElement.dataset.theme = ui.theme;
  mount(document.getElementById("app"), route().name === "tamu" ? h`${protoBar()}<main id="main" class="guest" tabindex="-1">${screen()}</main>` : h`${protoBar()}
    <div class="shell ${ui.menu ? "menu-open" : ""}"><button type="button" class="scrim no-print" data-do="menu" tabindex="-1" aria-label="Tutup menu"></button>
      <aside class="sidebar no-print" id="sidebar"><div class="brand"><span class="mark" aria-hidden="true">S</span><div>Satu Sehat Kobar<small>${has("mitra") ? "Akses mitra wilayah" : "Dinas Kesehatan Contoh"}</small></div></div><nav aria-label="Menu utama"><ul>${(has("mitra") ? PARTNER_MENU : MENU).filter((m) => m[3]()).map(([id, label, name]) => h`<li><a href="#/${id}" ${id === current ? new Html('aria-current="page"') : ""}>${icon(name)}${label}${id === "persetujuan" && count ? h`<span class="count">${count}<span class="visually-hidden"> menunggu</span></span>` : ""}</a></li>`)}</ul></nav></aside>
      <div class="body"><div class="topbar no-print"><button type="button" class="btn icon-only narrow-only" data-do="menu" aria-expanded="${ui.menu}" aria-controls="sidebar" aria-label="Menu">${icon("menu")}</button><span class="who">${me().name}<small>${me().position}</small></span><button type="button" class="btn icon-only" data-do="theme" aria-label="${ui.theme === "light" ? "Pakai tema gelap" : "Pakai tema terang"}">${icon("sun")}</button></div>
      <main id="main" tabindex="-1">${screen()}</main></div></div>`);
  document.title = `${document.querySelector("main h1")?.textContent ?? "Prototipe"} - Satu Sehat Kobar`;
  const pad = document.querySelector("canvas.sign-pad");
  if (pad) signPaint(pad);
  if (focus) (document.getElementById(focus) ?? document.querySelector(focus))?.focus();
}
const say = (text, tone = "success") => { const box = document.getElementById("toast"); box.className = `toast ${tone}`; box.textContent = text; clearTimeout(say.timer); say.timer = setTimeout(() => (box.className = "toast hidden"), 6000); };
const go = (to) => { ui.errors = {}; ui.form = null; ui.sign = []; ui.photo = {}; ui.photoOpen = {}; if (location.hash === `#/${to}`) render({ focus: "main h1" }); else location.hash = `/${to}`; };

/** A reason or a second confirmation. Resolves with the reason, or null when cancelled. */
function ask({ title, text, action, hint = "Paling sedikit 10 karakter. Terlihat oleh pembuat dan pelaksana.", reason = true, danger = true, password = false }) {
  const dialog = document.getElementById("dialog");
  mount(dialog, h`<form method="dialog" novalidate><h2 id="dialog-title">${title}</h2><p>${text}</p>${reason ? h`<div class="field"><label for="reason">Alasan</label><p class="hint" id="reason-hint">${hint}</p><textarea id="reason" rows="3" aria-describedby="reason-hint reason-error"></textarea><p class="error" id="reason-error" role="alert"></p></div>` : ""}${password ? h`<div class="field"><label for="reauth">Kata sandi Anda</label><p class="hint" id="reauth-hint">${hint}</p><input id="reauth" type="password" autocomplete="current-password" aria-describedby="reauth-hint reauth-error"><p class="error" id="reauth-error" role="alert"></p></div>` : ""}<div class="actions"><button class="btn" value="cancel" formnovalidate>Batal</button><button class="btn ${danger ? "danger" : "primary"}" value="ok">${action}</button></div></form>`);
  dialog.setAttribute("aria-labelledby", "dialog-title");
  return new Promise((resolve) => {
    dialog.querySelector("form").onsubmit = (event) => {
      const value = dialog.querySelector("#reason")?.value.trim() ?? "";
      if (event.submitter?.value === "ok" && password && !dialog.querySelector("#reauth").value) {
        event.preventDefault();
        dialog.querySelector("#reauth-error").textContent = "Masukkan kata sandi Anda.";
        dialog.querySelector("#reauth").setAttribute("aria-invalid", "true");
        dialog.querySelector("#reauth").focus();
        return;
      }
      if (event.submitter?.value === "ok" && reason && value.length < 10) {
        event.preventDefault();
        dialog.querySelector("#reason-error").textContent = "Tulis alasan, paling sedikit 10 karakter.";
        dialog.querySelector("#reason").setAttribute("aria-invalid", "true");
        dialog.querySelector("#reason").focus();
      }
    };
    dialog.onclose = () => resolve(dialog.returnValue === "ok" ? dialog.querySelector("#reason")?.value.trim() ?? "" : null);
    dialog.returnValue = "";
    dialog.showModal();
    const box = dialog.querySelector("#reason");
    if (box) box.oninput = () => { if (box.value.trim().length >= 10) { box.removeAttribute("aria-invalid"); dialog.querySelector("#reason-error").textContent = ""; } };
    (box ?? dialog.querySelector("#reauth") ?? dialog.querySelector("button")).focus();
  });
}
const attempt = (work, message, after) => { try { work(); say(message); after?.(); } catch (error) { if (!(error instanceof R.RuleError)) throw error; say(error.message, "danger"); render(); } };

// ------------------------------------------------------------------ actions
const draft = () => R.byId(state.orders, route().args[0]);
const newOrder = (agenda) => {
  const code = `ST-${["7QDGY", "4KZJT", "9FBRS"][state.orders.length - 10] ?? `X${state.orders.length}`}`;
  state.orders.push({ id: code, code, createdBy: ui.me, agendaId: agenda?.id ?? null, unitId: me().unitId, title: agenda?.title ?? "", basisText: "", taskText: "", startsOn: agenda?.startsOn ?? "", endsOn: agenda?.endsOn ?? "", agendaDates: agenda ? [agenda.startsOn, agenda.endsOn] : null,
    members: [{ personId: ui.me, isLead: true }], destinations: [{ place: agenda?.place ?? "", arriveOn: agenda?.startsOn ?? "", leaveOn: agenda?.endsOn ?? "" }], costs: [], departFrom: unitName(R.institutionOf(state, me().unitId)), transportMode: "Kendaraan dinas", status: "draft", rounds: [], documents: [], events: [] });
  ui.step = 1;
  go(`st/${code}/ubah`);
};
/** Keeps what has been typed in the visit form, so that a photo step does not lose it. */
const keepForm = () => { const form = document.querySelector("form[data-submit='visit-staff'], form[data-submit='visit-guest']"); if (form) ui.form = visitValues(form); };
const ACTIONS = {
  focus: (id) => document.getElementById(id)?.focus(), menu: () => { ui.menu = !ui.menu; render({ focus: ui.menu ? "#sidebar a" : "main" }); }, theme: () => { ui.theme = ui.theme === "light" ? "dark" : "light"; render(); },
  reset: () => { state = createState(); ui.query = {}; ui.desk = { point: "", status: "", recap: "" }; ui.guest = {}; ui.view = "normal"; say("Data contoh dikembalikan."); go(homeOf()); }, retry: () => { ui.view = "normal"; render({ focus: "main h1" }); }, "clear-search": () => { delete ui.query[route().name]; render({ focus: "q" }); }, print: () => window.print(),
  "agenda-tab": (id) => { ui.agendaTab = id; render({ focus: `[data-id="${id}"]` }); },
  "propose-agenda": (id) => { R.byId(state.agendas, id).status = "proposed"; R.byId(state.agendas, id).note = null; say("Agenda diajukan ke pejabat unit."); render({ focus: "main h1" }); },
  "confirm-agenda": (id) => { R.byId(state.agendas, id).status = "confirmed"; say("Agenda dikonfirmasi."); render({ focus: "main h1" }); },
  "return-agenda": async (id) => { const reason = await ask({ title: "Kembalikan agenda?", text: "Agenda kembali menjadi draf pembuatnya.", action: "Kembalikan", danger: false }); if (reason !== null) { Object.assign(R.byId(state.agendas, id), { status: "draft", note: reason }); say("Agenda dikembalikan."); render({ focus: "main h1" }); } },
  "cancel-agenda": async (id) => {
    const agenda = R.byId(state.agendas, id), active = R.activeOrdersOf(state, agenda);
    if (active.length) return say(`Agenda masih memiliki Surat Tugas aktif: ${active.map((o) => o.code).join(", ")}. Selesaikan atau batalkan dulu.`, "danger");
    const reason = await ask({ title: "Batalkan agenda?", text: "Agenda yang dibatalkan tidak dapat diaktifkan lagi.", action: "Batalkan agenda" });
    if (reason !== null) attempt(() => R.cancelAgenda(state, agenda, reason), "Agenda dibatalkan.", () => render({ focus: "main h1" }));
  },
  "order-from-agenda": (id) => newOrder(R.byId(state.agendas, id)), "new-order": () => newOrder(),
  "goto-step": (id) => { keep(); ui.errors = {}; ui.step = Number(id); render({ focus: "main form h2" }); }, "prev-step": () => { keep(); ui.errors = {}; ui.step -= 1; render({ focus: "main form h2" }); },
  "add-member": (id) => { const o = draft(); o.members.push({ personId: id, isLead: o.members.length === 0 }); ui.errors = {}; ui.staffQuery = ""; render({ focus: "staff" }); },
  "remove-member": (id) => { const o = draft(), lead = o.members.find((m) => m.personId === id).isLead; o.members = o.members.filter((m) => m.personId !== id); if (lead && o.members[0]) o.members[0].isLead = true; o.costs = o.costs.filter((c) => c.memberId !== id); render({ focus: "members" }); },
  lead: (id) => { draft().members.forEach((m) => (m.isLead = m.personId === id)); render({ focus: "members" }); },
  "add-destination": () => { keep(); const o = draft(); o.destinations.push({ place: "", arriveOn: o.startsOn, leaveOn: o.endsOn }); render({ focus: `place-${o.destinations.length - 1}` }); }, "remove-destination": (id) => { keep(); draft().destinations.splice(Number(id), 1); render({ focus: "place-0" }); },
  "add-cost": () => { keep(); const o = draft(); o.costs.push({ memberId: null, component: "transport", fund: "CONTOH-A", quantity: "1.00", unitLabel: "kali", unitPrice: "0.00" }); render({ focus: `component-${o.costs.length - 1}` }); }, "remove-cost": (id) => { keep(); draft().costs.splice(Number(id), 1); render({ focus: "main form h2" }); },
  "cancel-order": async (id) => { const reason = await ask({ title: "Batalkan Surat Tugas?", text: "Surat Tugas tetap dapat dibaca, tetapi tidak dapat dilanjutkan.", action: "Batalkan Surat Tugas" }); if (reason !== null) attempt(() => R.cancelOrder(state, R.byId(state.orders, id), ui.me, reason), "Surat Tugas dibatalkan.", () => render({ focus: "main h1" })); },
  approve: (id) => decideWith(id, "approve", "", "Disetujui."),
  "return-order": async (id) => { const reason = await ask({ title: "Kembalikan untuk diperbaiki?", text: "Setelah diperbaiki, persetujuan dimulai lagi dari langkah pertama.", action: "Kembalikan", danger: false }); if (reason !== null) decideWith(id, "return", reason, "Dikembalikan ke pembuatnya."); },
  "reject-order": async (id) => { const reason = await ask({ title: "Tolak Surat Tugas?", text: "Penolakan bersifat akhir. Bila masih dapat diperbaiki, pilih Kembalikan.", action: "Tolak" }); if (reason !== null) decideWith(id, "reject", reason, "Surat Tugas ditolak."); },
  revoke: async (id) => { const reason = await ask({ title: "Cabut dokumen?", text: "Surat Tugas dan semua SPD-nya dicabut. Nomornya menjadi batal dan tidak dipakai ulang.", action: "Cabut dokumen" }); if (reason !== null) attempt(() => R.revokeDocuments(state, R.byId(state.orders, id), ui.me, reason), "Dokumen dicabut.", () => render({ focus: "main h1" })); },
  "visit-out": (id) => attempt(() => R.checkOut(state, R.byId(state.visits, id), me().name), "Waktu pulang dicatat.", () => render({ focus: route().args[0] ? "main h1" : `[data-id="${id}"]` })),
  "visit-cancel": async (id) => { const reason = await ask({ title: "Batalkan kunjungan?", text: "Catatannya tetap ada di riwayat, tetapi tidak dihitung dan tidak dicetak.", action: "Batalkan kunjungan" }); if (reason !== null) attempt(() => R.cancelVisit(state, R.byId(state.visits, id), me().name, reason), "Kunjungan dibatalkan.", () => render({ focus: "main h1" })); },
  "clear-sign": () => { ui.sign = []; render({ focus: "signature" }); },
  "photo-take": () => { keepForm(); ui.photo = { taken: true, cameraError: false }; delete ui.errors.photo; render({ focus: "photo" }); },
  "photo-denied": () => { keepForm(); ui.photo = { taken: false, cameraError: true }; ui.errors = { ...ui.errors, photo: R.photoError(ui.photo, route().name !== "tamu") }; render({ focus: "error-summary" }); },
  "photo-open": (id) => { const v = R.byId(state.visits, id); if (!v || !seesPhoto(v)) return say("Anda tidak berhak melihat foto ini.", "danger"); attempt(() => R.openPhoto(state, v, me().name), "Foto dibuka dan pembukaannya tercatat.", () => { ui.photoOpen[id] = true; render({ focus: `[data-id="${id}"]` }); }); },
  "csv-sim": () => say("Unduhan CSV hanya simulasi. Tidak ada berkas yang dibuat."),
  "rotate-qr": async (id) => { const point = pointOf(id), reason = await ask({ title: "Ganti kode QR?", text: "Konfirmasi tambahan diperlukan. QR yang lama langsung berhenti berfungsi dan poster yang terpasang harus dicetak ulang dan diganti.", hint: "Paling sedikit 10 karakter. Tercatat di jejak audit.", action: "Ganti QR" }); if (reason !== null) attempt(() => R.rotateQr(state, point, reason), "QR diganti. Cetak poster yang baru.", () => render({ focus: "main h1" })); },
  "guest-leave": () => attempt(() => R.checkOut(state, R.byId(state.visits, ui.guest.visitId), "Tamu (QR)"), "Waktu pulang tercatat.", () => render({ focus: "main h1" })),
  "withdraw-share": async (id) => { const reason = await ask({ title: "Tarik pemberitahuan?", text: "Penerima melihat kegiatan ini sebagai batal, beserta alasan Anda.", hint: "Paling sedikit 10 karakter. Terlihat oleh penerima di luar dinas.", action: "Tarik" }); if (reason !== null) attempt(() => R.withdrawShare(state, R.byId(state.agendas, id), ui.me, reason), "Pemberitahuan ditarik.", () => render({ focus: "main h1" })); },
  "request-otp": (id) => { const [orderId, docId] = id.split("/"); ui.errors = {}; attempt(() => R.requestOtp(state, R.byId(state.orders, orderId), docId, ui.me), "Kode diminta ke BSrE (simulasi).", () => render({ focus: "otp" })); },
  "to-paper": async (id) => { const [orderId, docId] = id.split("/"), reason = await ask({ title: "Alihkan ke kertas?", text: "Nomornya tetap. Naskah dicetak dan ditandatangani basah.", action: "Alihkan", danger: false }); if (reason !== null) attempt(() => R.switchToPaper(state, R.byId(state.orders, orderId), docId, ui.me, reason), "Dialihkan ke kertas.", () => render({ focus: "main h1" })); },
  acknowledge: (id) => attempt(() => R.acknowledge(state, id, ui.me), "Tercatat. Unit penyelenggara tahu Anda sudah menerimanya.", () => render({ focus: "main h1" })),
  "revoke-partner": async (id) => { const s = R.stakeholder(state, id), reason = await ask({ title: "Akhiri akses?", text: `${s.position} tidak dapat membuka jadwal lagi.`, hint: "Paling sedikit 10 karakter. Tercatat di jejak audit.", action: "Akhiri akses" }); if (reason !== null) { s.revoked = true; say("Akses diakhiri."); render({ focus: "main h1" }); } },
  "publish-policy": async (id) => { const policy = R.byId(state.policies, id), ok = await ask({ title: "Terbitkan versi ini?", text: `Berlaku mulai ${formatDate(policy.effectiveFrom)} untuk pengajuan baru.`, action: "Terbitkan", reason: false, danger: false }); if (ok !== null) attempt(() => R.publishPolicy(policy, ui.me), "Versi alur diterbitkan.", () => render({ focus: "main h1" })); }
};
function decideWith(id, decision, reason, message) {
  const order = R.byId(state.orders, id);
  attempt(() => R.decide(state, order, ui.me, decision, reason, R.currentRound(order).digest), `${order.code}: ${message}`, () => go("persetujuan"));
}

/** Copy the visible wizard form into the draft, so moving between steps never loses typing. */
function keep() {
  const form = document.querySelector("main form[data-submit^='step-']");
  if (!form) return;
  const o = draft(), f = Object.fromEntries(new FormData(form));
  if (ui.step === 1) Object.assign(o, { title: f.title, taskText: f.taskText, basisText: f.basisText ?? "", startsOn: f.startsOn, endsOn: f.endsOn });
  if (ui.step === 3) o.destinations = o.destinations.map((_, i) => ({ place: f[`place-${i}`], arriveOn: f[`arriveOn-${i}`], leaveOn: f[`leaveOn-${i}`] }));
  if (ui.step === 4 && "departFrom" in f) Object.assign(o, { departFrom: f.departFrom, transportMode: f.transportMode });
  if (ui.step === 4) o.costs = o.costs.map((c, i) => ({ ...c, component: f[`component-${i}`], memberId: f[`member-${i}`] || null, unitLabel: f[`unit-${i}`], quantity: decimal(f[`cost-quantity-${i}`], c.quantity), unitPrice: decimal(f[`cost-price-${i}`], c.unitPrice) }));
}
/** "100.000" and "2,5" as Indonesians type them; null when it is not a number. */
const parseDecimal = (text) => { const clean = text.trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."); return /^\d{1,12}(\.\d{1,2})?$/.test(clean) ? `${clean.split(".")[0]}.${(clean.split(".")[1] ?? "").padEnd(2, "0")}` : null; };
const decimal = (text, fallback) => parseDecimal(text) ?? fallback;
function advance(order) {
  const errors = Object.fromEntries(Object.entries(R.validateOrder(order)).filter(([key]) => STEP_OF(key) === ui.step));
  ui.errors = errors;
  if (!Object.keys(errors).length) ui.step += 1;
  render({ focus: Object.keys(errors).length ? "error-summary" : "main form h2" });
}
const shareValues = (form) => { const data = new FormData(form); return { shareTitle: data.get("shareTitle"), shareNote: data.get("shareNote"), sharePlace: data.get("sharePlace"), targets: data.getAll("targets"), confirmed: data.has("confirmed") }; };
const SUBMITS = {
  search: (f) => { ui.query[route().name] = f.q.trim(); render({ focus: "q" }); },
  "save-agenda": (f) => {
    ui.errors = {}; ui.form = f;
    if (f.title.trim().length < 3) ui.errors.title = "Isi judul, paling sedikit 3 karakter.";
    if (!f.startsOn) ui.errors.startsOn = "Pilih tanggal mulai.";
    if (!f.endsOn) ui.errors.endsOn = "Pilih tanggal selesai."; else if (f.endsOn < f.startsOn) ui.errors.endsOn = "Tanggal selesai tidak boleh mendahului tanggal mulai.";
    if (f.place.trim().length < 2) ui.errors.place = "Isi tempat kegiatan.";
    if (Object.keys(ui.errors).length) return render({ focus: "error-summary" });
    const id = `A${state.agendas.length + 1}`;
    state.agendas.push({ ...f, time: f.time.replace(":", "."), id, unitId: me().unitId, status: "draft", createdBy: ui.me, note: null });
    say("Draf agenda tersimpan."); go(`agenda/${id}`);
  },
  "step-task": () => { keep(); const o = draft(); if (o.destinations.length === 1 && o.startsOn && o.endsOn) { const d = o.destinations[0]; if (!d.arriveOn || d.arriveOn < o.startsOn) d.arriveOn = o.startsOn; if (!d.leaveOn || d.leaveOn > o.endsOn) d.leaveOn = o.endsOn; } advance(o); },
  "step-members": () => advance(draft()), "step-destinations": () => { keep(); advance(draft()); },
  "step-costs": (f) => {
    const errors = {};
    draft().costs.forEach((_, i) => { if (!parseDecimal(f[`cost-quantity-${i}`])) errors[`cost-quantity-${i}`] = `Volume baris ${i + 1} harus berupa angka.`; const price = parseDecimal(f[`cost-price-${i}`]); if (!price || price === "0.00") errors[`cost-price-${i}`] = `Isi harga satuan baris ${i + 1}.`; });
    if (draft().costs.length && f.departFrom.trim().length < 2) errors.departFrom = "Isi tempat berangkat.";
    keep();
    ui.errors = errors;
    if (!Object.keys(errors).length) ui.step = 5;
    render({ focus: Object.keys(errors).length ? "error-summary" : "main form h2" });
  },
  "submit-order": () => {
    const o = draft(), errors = R.validateOrder(o), keys = Object.keys(errors);
    if (keys.length) { ui.errors = errors; ui.step = STEP_OF(keys[0]); return render({ focus: "error-summary" }); }
    attempt(() => R.submitOrder(state, o, ui.me), `${o.code} diajukan.`, () => go(`st/${o.id}`));
  },
  issue: (f, form) => { const o = R.byId(state.orders, form.dataset.id); if (!f.datedOn) { ui.errors = { datedOn: "Pilih tanggal naskah." }; return render({ focus: "error-summary" }); } attempt(() => R.issueDocuments(state, o, ui.me, f.datedOn), "Dokumen terbit dan bernomor.", () => go(`dokumen/${o.id}`)); },
  sign: (f, form) => { const [orderId, docId] = form.dataset.id.split("/"); if (!/^\d{6}$/.test(f.otp.trim())) { ui.errors = { otp: "Isi enam angka dari e-mail BSrE." }; return render({ focus: "error-summary" }); } ui.errors = {}; attempt(() => R.signDocument(state, R.byId(state.orders, orderId), docId, ui.me, f.otp), "Ditandatangani dan diverifikasi.", () => render({ focus: "main h1" })); },
  "confirm-archive": (f, form) => { ui.form = f; ui.errors = R.confirmArchive(state, form.dataset.id, ui.me, f.externalNumber, f.datedOn); if (Object.keys(ui.errors).length) return render({ focus: "error-summary" }); say("Nomor SRIKANDI tercatat."); go("srikandi"); },
  "share-agenda": (_, form) => { const f = shareValues(form), a = R.byId(state.agendas, form.dataset.id); ui.form = f; let errors; attempt(() => { errors = R.shareAgenda(state, a, ui.me, { title: f.shareTitle, note: f.shareNote, place: f.sharePlace, targets: f.targets, confirmed: f.confirmed }); if (Object.keys(errors).length) throw new R.RuleError("VALIDATION_ERROR", `Masih ada ${Object.keys(errors).length} isian yang perlu diperiksa.`); }, "Pemberitahuan dibagikan.", () => go(`agenda/${a.id}`)); if (Object.keys(errors ?? {}).length) { ui.errors = errors; render({ focus: "error-summary" }); } },
  "assign-partner": (f) => { ui.form = f; ui.errors = R.assignStakeholder(state, { path: "", ...f }); if (Object.keys(ui.errors).length) return render({ focus: "error-summary" }); say("Akses diberikan."); go("mitra"); },
  "visit-staff": (_, form) => {
    const values = visitValues(form), point = pointOf(values.pointId);
    if (!point || !deskPoints().includes(point)) return say("Titik ini bukan titik Anda.", "danger");
    ui.form = values; ui.errors = R.validateVisit(state, point, values, { staff: true, strokes: ui.sign, photo: ui.photo });
    if (Object.keys(ui.errors).length) return render({ focus: "error-summary" });
    const visit = R.recordVisit(state, point, values, { channel: "staff", actor: me().name, strokes: ui.sign, signatureData: padData(), delegated: values.delegated, photo: ui.photo });
    say(`Tamu dicatat. Nomor kunjungan ${visit.no}.`); go("buku-tamu");
  },
  "visit-guest": (_, form) => {
    const point = R.pointByToken(state, ui.guest.token), values = visitValues(form);
    if (!point || R.guestBlock(state, point) || (point.passwordOn && !ui.guest.unlocked)) return say("Buku tamu sedang tidak dapat diisi. Silakan menemui petugas.", "danger");
    ui.form = values; ui.errors = R.validateVisit(state, point, values, { strokes: ui.sign, photo: ui.photo });
    if (Object.keys(ui.errors).length) return render({ focus: "error-summary" });
    const visit = R.recordVisit(state, point, values, { channel: "qr", actor: "Tamu (QR)", strokes: ui.sign, signatureData: padData(), photo: ui.photo });
    ui.guest.visitId = visit.id; ui.form = null; ui.sign = []; ui.photo = {}; render({ focus: "main h1" });
  },
  "guest-password": (f) => {
    const point = R.pointByToken(state, ui.guest.token);
    if (!point || R.guestBlock(state, point)) return render({ focus: "main h1" });
    const result = R.checkGuestPassword(state, point, f.guestPassword ?? "");
    if (result.ok) { ui.guest.unlocked = true; ui.errors = {}; return render({ focus: "main h1" }); }
    ui.errors = result.locked ? {} : { guestPassword: "Kata sandi salah. Tanyakan kepada petugas." };
    render({ focus: result.locked ? "main h1" : "error-summary" });
  },
  "visit-correct": (_, form) => {
    const v = R.byId(state.visits, form.dataset.id), values = Object.fromEntries(new FormData(form));
    ui.form = values; ui.errors = R.correctionErrors(values);
    if (Object.keys(ui.errors).length) return render({ focus: "error-summary" });
    attempt(() => R.correctVisit(state, v, me().name, values), "Koreksi tersimpan.", () => go(`buku-tamu/${v.id}`));
  },
  "save-point": (_, form) => {
    const values = pointValues(form), point = form.dataset.id === "baru" ? null : pointOf(form.dataset.id);
    ui.form = { ...values, newPassword: "" }; ui.errors = R.pointErrors(state, values, point);
    if (Object.keys(ui.errors).length) return render({ focus: "error-summary" });
    const saved = R.savePoint(state, point, values);
    say("Pengaturan titik tersimpan."); go(`titik-tamu/${saved.id}`);
  },
  "assign-holder": async (f) => {
    const [unitId, roleKey] = f.slot.split("/"), holder = { unitId, roleKey, personId: f.personId, capacity: f.capacity, decree: f.decree, from: f.from, to: f.to || null };
    ui.form = f; ui.errors = R.holderErrors(holder); if (Object.keys(ui.errors).length) return render({ focus: "error-summary" });
    // SOP-002 step 4 and the step_up flag of ssk.office_holders.assign: the password is asked again. The prototype checks only that something was typed.
    const confirmed = await ask({ title: "Tetapkan pejabat?", text: `${R.CAPACITIES[f.capacity]}: ${nameOf(f.personId)}, ${formatDate(f.from)}${f.to ? ` sampai ${formatDate(f.to)}` : ""}. Konfirmasi tambahan diperlukan karena wewenang menyetujui berpindah.`, hint: "Masukkan kata sandi sekali lagi. Prototipe tidak memeriksa isinya.", action: "Tetapkan", reason: false, danger: false, password: true });
    if (confirmed === null) return;
    ui.errors = R.assignHolder(state, holder); if (Object.keys(ui.errors).length) return render({ focus: "error-summary" }); say("Pejabat ditetapkan."); go("pejabat");
  }
};

// ------------------------------------------------------------------- events
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-do]");
  if (!target) return;
  if (target.tagName === "A") event.preventDefault();
  ACTIONS[target.dataset.do](target.dataset.id);
});
document.addEventListener("submit", (event) => {
  const form = event.target.closest("[data-submit]");
  if (!form) return;
  event.preventDefault();
  SUBMITS[form.dataset.submit](Object.fromEntries(new FormData(form)), form);
});
document.addEventListener("input", (event) => {
  if (event.target.dataset.live !== "staff") return;
  ui.staffQuery = event.target.value;
  const at = event.target.selectionStart;
  render({ focus: "staff" });
  document.getElementById("staff").setSelectionRange(at, at);
});
document.addEventListener("change", async (event) => {
  const { change, upload, order } = event.target.dataset;
  if (change === "persona") { ui.me = event.target.value; ui.query = {}; ui.desk = { point: "", status: "", recap: "" }; go(homeOf()); }
  if (change === "partner-level") { ui.form = { ...Object.fromEntries(new FormData(event.target.form)), path: "" }; ui.errors = {}; render({ focus: "level" }); }
  if (event.target.name === "targets") { ui.form = shareValues(event.target.form); delete ui.errors.targets; render({ focus: `[value="${event.target.value}"]` }); }
  if (change === "desk-filter") { ui.desk[event.target.dataset.key] = event.target.value; render({ focus: event.target.id }); }
  if (change === "visit-form") {
    const form = event.target.form, values = visitValues(form);
    if (event.target.id === "pointId") Object.assign(values, { unitId: "", hostId: "", hostText: "" });
    if (event.target.id === "unitId") Object.assign(values, { hostId: "", hostText: "" });
    ui.form = values; ui.errors = {}; render({ focus: event.target.id });
  }
  if (change === "point-form") { ui.form = pointValues(event.target.form); ui.errors = {}; render({ focus: event.target.id }); }
  if (change === "view") { ui.view = event.target.value; render({ focus: "[data-change='view']" }); }
  if (upload) {
    const file = event.target.files[0];
    if (!file) return;
    const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
    attempt(() => R.attachSigned(state, R.byId(state.orders, order), upload, ui.me, { name: file.name, size: file.size, isPdf: head === "%PDF-" }), "Pindaian tersimpan di halaman ini saja.", () => render({ focus: "main h1" }));
  }
});
let stroke = null;
document.addEventListener("pointerdown", (event) => {
  const pad = event.target.closest?.("canvas.sign-pad");
  if (!pad) return;
  event.preventDefault(); pad.setPointerCapture?.(event.pointerId);
  stroke = [padPoint(pad, event)]; ui.sign.push(stroke); signPaint(pad);
});
document.addEventListener("pointermove", (event) => { const pad = stroke && document.querySelector("canvas.sign-pad"); if (!pad) return; stroke.push(padPoint(pad, event)); signPaint(pad); });
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { stroke = null; });
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && ui.menu) { ui.menu = false; render({ focus: "[data-do='menu'][aria-expanded]" }); } });
window.addEventListener("hashchange", () => {
  if (location.hash && !location.hash.startsWith("#/")) return;
  ui.form = null; ui.sign = []; ui.photo = {}; ui.photoOpen = {}; ui.guest = {};
  ui.errors = {}; ui.menu = false; ui.staffQuery = "";
  if (!(route().args[1] === "ubah")) ui.step = 1;
  render({ focus: route().name === "persetujuan" && route().args[0] ? "review-title" : "main h1" });
  window.scrollTo(0, 0);
});
render();
