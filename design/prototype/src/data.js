/** Synthetic starting data. Every person, unit, number and amount is invented. */
import { decide, currentRound, issueDocuments, attachSigned, submitOrder } from "./rules.js";

const nip = (n) => "99".padEnd(14, "0") + String(n).padStart(4, "0");
const staff = (n, position, unitId, roles = ["pegawai"], rank = "Penata, III/c") =>
  ({ id: `P${n}`, name: `Pegawai Contoh ${String(n).padStart(2, "0")}`, nip: nip(n), rank, position, unitId, roles });
const official = (n, position, unitId) =>
  ({ id: `J${n}`, name: `Pejabat Contoh ${String(n).padStart(2, "0")}`, nip: nip(100 + n), rank: "Pembina, IV/a", position, unitId, roles: ["pejabat", "pegawai"] });

export function createState() {
  const state = {
    minutes: 0, sequences: {}, numbers: [],
    units: [
      { id: "DIN", name: "Dinas Kesehatan Contoh", kind: "Dinas", orgLevel: "dinas", code: "DINKES", institutionId: "DIN", parentId: null },
      { id: "SEK", name: "Sekretariat", kind: "Sekretariat", orgLevel: "dinas", code: "SEK", institutionId: "DIN", parentId: "DIN" },
      { id: "BA", name: "Bidang Contoh A", kind: "Bidang", orgLevel: "dinas", code: "BID-A", institutionId: "DIN", parentId: "DIN" },
      { id: "BB", name: "Bidang Contoh B", kind: "Bidang", orgLevel: "dinas", code: "BID-B", institutionId: "DIN", parentId: "DIN" },
      { id: "PK", name: "Puskesmas Contoh 1", kind: "Puskesmas", orgLevel: "faskes", code: "PKM-1", institutionId: "PK", parentId: "DIN" }
    ],
    people: [
      staff(1, "Pengelola Program Contoh", "BA"), staff(2, "Pelaksana Contoh", "BA"),
      staff(3, "Analis Contoh", "BA", ["pegawai"], "Penata Muda, III/a"), staff(4, "Pengemudi Contoh", "SEK", ["pegawai"], ""),
      staff(5, "Pranata Contoh", "BB"), staff(6, "Operator Surat Contoh", "SEK", ["operator", "pegawai"]),
      staff(7, "Admin Organisasi Contoh", "SEK", ["admin", "pegawai"]), staff(8, "Auditor Contoh", "SEK", ["auditor"]),
      staff(9, "Analis Kepegawaian Contoh", "SEK", ["admin", "pegawai"]),
      official(1, "Kepala Bidang Contoh A", "BA"), official(2, "Sekretaris Dinas Contoh", "SEK"),
      official(3, "Verifikator Keuangan Contoh", "SEK"), official(4, "Kepala Dinas Contoh", "DIN"),
      official(5, "Kepala Bidang Contoh B", "BB"), official(6, "Kepala Tata Usaha Contoh", "PK"),
      official(7, "Verifikator Keuangan Puskesmas Contoh", "PK"), official(8, "Kepala Puskesmas Contoh", "PK")
    ],
    holders: [
      ["BA", "unit_head", "J1"], ["BB", "unit_head", "J5"], ["DIN", "secretary", "J2"], ["DIN", "finance_verifier", "J3"], ["DIN", "final_approver", "J4"],
      ["PK", "admin_head", "J6"], ["PK", "finance_verifier", "J7"], ["PK", "final_approver", "J8"]
    ].map(([unitId, roleKey, personId], i) => ({ id: `H${i + 1}`, unitId, roleKey, personId, capacity: "definitive", decree: `CONTOH-SK-${String(i + 1).padStart(2, "0")}`, from: "2027-01-01", to: null, revoked: false })),
    policies: [
      { id: "PL1", orgLevel: "dinas", version: 1, status: "published", effectiveFrom: "2027-01-01", createdBy: "P9", steps: [
        { roleKey: "unit_head", unitSource: "own_unit", condition: "always", isFinal: false }, { roleKey: "secretary", unitSource: "institution", condition: "always", isFinal: false },
        { roleKey: "finance_verifier", unitSource: "institution", condition: "has_cost", isFinal: false }, { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] },
      { id: "PL2", orgLevel: "faskes", version: 1, status: "published", effectiveFrom: "2027-01-01", createdBy: "P9", steps: [
        { roleKey: "admin_head", unitSource: "own_unit", condition: "always", isFinal: false }, { roleKey: "finance_verifier", unitSource: "institution", condition: "has_cost", isFinal: false },
        { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] },
      { id: "PL3", orgLevel: "dinas", version: 2, status: "draft", effectiveFrom: "2027-04-01", createdBy: "P9", steps: [
        { roleKey: "unit_head", unitSource: "own_unit", condition: "always", isFinal: false }, { roleKey: "finance_verifier", unitSource: "institution", condition: "has_cost", isFinal: false },
        { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] }
    ],
    templates: [
      { id: "T1", type: "st", version: 1, status: "published", createdBy: "P9" },
      { id: "T2", type: "spd", version: 1, status: "published", createdBy: "P9" },
      { id: "T3", type: "st", version: 2, status: "draft", createdBy: "P9" }
    ],
    agendas: [
      { id: "A1", title: "Supervisi imunisasi di Puskesmas Contoh 1", startsOn: "2027-02-08", endsOn: "2027-02-09", time: "08.00", place: "Puskesmas Contoh 1", unitId: "BA", status: "confirmed", createdBy: "P1" },
      { id: "A2", title: "Pertemuan koordinasi program gizi", startsOn: "2027-02-11", endsOn: "2027-02-11", time: "09.00", place: "Aula Contoh", unitId: "BA", status: "proposed", createdBy: "P2" },
      { id: "A3", title: "Pemeriksaan kualitas air di Desa Contoh", startsOn: "2027-02-16", endsOn: "2027-02-16", time: "08.00", place: "Desa Contoh", unitId: "BA", status: "draft", createdBy: "P1" },
      { id: "A4", title: "Pelatihan kader posyandu", startsOn: "2027-02-23", endsOn: "2027-02-24", time: "08.30", place: "Balai Desa Contoh 2", unitId: "BA", status: "confirmed", createdBy: "P1" },
      { id: "A5", title: "Kunjungan lapangan surveilans", startsOn: "2027-02-18", endsOn: "2027-02-18", time: "08.00", place: "Kecamatan Contoh", unitId: "BA", status: "confirmed", createdBy: "P2" },
      { id: "A6", title: "Rapat evaluasi Bidang B", startsOn: "2027-02-10", endsOn: "2027-02-10", time: "13.00", place: "Ruang Rapat Contoh", unitId: "BB", status: "confirmed", createdBy: "P5" }
    ].map((a) => ({ description: "", note: null, ...a })),
    orders: []
  };

  const daily = (memberId, days) => ({ memberId, component: "daily_allowance", fund: "CONTOH-A", quantity: `${days}.00`, unitLabel: "hari", unitPrice: "100000.00" });
  const transport = (price) => ({ memberId: null, component: "transport", fund: "CONTOH-A", quantity: "1.00", unitLabel: "kali", unitPrice: price });
  const add = (code, createdBy, agendaId, fields) => {
    const agenda = state.agendas.find((a) => a.id === agendaId);
    const order = {
      id: code, code, createdBy, agendaId: agendaId ?? null, unitId: "BA", title: agenda?.title ?? "", basisText: "", taskText: "Melaksanakan kegiatan sesuai agenda.",
      startsOn: agenda?.startsOn ?? "", endsOn: agenda?.endsOn ?? "", agendaDates: agenda ? [agenda.startsOn, agenda.endsOn] : null,
      members: [], destinations: [], costs: [], status: "draft", rounds: [], documents: [], events: [], ...fields
    };
    if (!order.destinations.length) order.destinations = [{ place: agenda?.place ?? "Tempat Contoh", arriveOn: order.startsOn, leaveOn: order.endsOn }];
    state.orders.push(order);
    return order;
  };
  const members = (...ids) => ids.map((personId, i) => ({ personId, isLead: i === 0 }));
  const run = (order, approvers) => {
    submitOrder(state, order, order.createdBy);
    for (const id of approvers) decide(state, order, id, "approve", "", currentRound(order).digest);
  };

  const signed = add("ST-6VJKM", "P2", null, { title: "Pengambilan logistik vaksin", basisText: "Permintaan gudang farmasi, contoh 01", taskText: "Mengambil dan mengantar vaksin dengan rantai dingin.", startsOn: "2027-01-20", endsOn: "2027-01-20", members: members("P2", "P4"), destinations: [{ place: "Gudang Farmasi Contoh", arriveOn: "2027-01-20", leaveOn: "2027-01-20" }], costs: [transport("250000.00")] });
  run(signed, ["J1", "J2", "J3", "J4"]);
  issueDocuments(state, signed, "P6", "2027-01-18");
  attachSigned(state, signed, signed.documents[0].id, "P6", { name: "st-contoh.pdf", size: 1_400_000, isPdf: true });

  const rejected = add("ST-3RNYC", "P1", null, { title: "Studi banding ke kota lain", basisText: "Usulan bidang, contoh 02", startsOn: "2027-03-02", endsOn: "2027-03-05", members: members("P1", "P2", "P3") });
  run(rejected, ["J1"]);
  decide(state, rejected, "J2", "reject", "Kegiatan tidak ada dalam rencana tahun ini.", currentRound(rejected).digest);

  run(add("ST-7K3QF", "P1", "A1", { taskText: "Melaksanakan supervisi pencatatan imunisasi dan rantai dingin.", members: members("P1", "P2"), costs: [daily("P1", 2), daily("P2", 2), transport("350000.00")] }), ["J1"]);

  const returned = add("ST-9QWEH", "P1", null, { title: "Verifikasi data kunjungan rumah", basisText: "Rapat bidang 25 Januari, contoh 03", taskText: "Mencocokkan catatan kunjungan rumah.", startsOn: "2027-02-15", endsOn: "2027-02-15", members: members("P1", "P3"), destinations: [{ place: "Desa Contoh 3", arriveOn: "2027-02-15", leaveOn: "2027-02-15" }], costs: [daily("P1", 1), daily("P3", 1)] });
  run(returned, ["J1"]);
  decide(state, returned, "J2", "return", "Tujuan baru satu desa, sedangkan uraian menyebut dua desa. Lengkapi tujuannya.", currentRound(returned).digest);

  run(add("ST-4BTZN", "P2", null, { title: "Pendampingan posyandu terpadu", basisText: "Undangan kecamatan, contoh 04", taskText: "Mendampingi pelaksanaan posyandu terpadu.", startsOn: "2027-02-04", endsOn: "2027-02-04", members: members("P2", "P3"), destinations: [{ place: "Balai Desa Contoh 4", arriveOn: "2027-02-04", leaveOn: "2027-02-04" }], costs: [transport("150000.00")] }), ["J1", "J2", "J3", "J4"]);

  run(add("ST-8HDPL", "P3", null, { title: "Rapat koordinasi lintas sektor", basisText: "Undangan rapat, contoh 05", taskText: "Mewakili bidang pada rapat koordinasi.", startsOn: "2027-02-12", endsOn: "2027-02-12", members: members("P3"), destinations: [{ place: "Kantor Kecamatan Contoh", arriveOn: "2027-02-12", leaveOn: "2027-02-12" }] }), ["J1", "J2"]);

  run(add("ST-2M9XA", "P2", "A5", { endsOn: "2027-02-22", taskText: "Melakukan surveilans di satu kecamatan selama satu hari.", members: members("P2"), destinations: [{ place: "Kecamatan Contoh", arriveOn: "2027-02-18", leaveOn: "2027-02-18" }], costs: [daily("P2", 5)] }), []);

  return state;
}
