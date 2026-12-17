/** Synthetic starting data. Every person, unit, number and amount is invented. */
import { decide, currentRound, issueDocuments, attachSigned, submitOrder, TODAY, digestPhrase } from "./rules.js";

const nip = (n) => "99".padEnd(14, "0") + String(n).padStart(4, "0");
const staff = (n, position, unitId, roles = ["pegawai"], rank = "Penata, III/c") =>
  ({ id: `P${n}`, name: `Pegawai Contoh ${String(n).padStart(2, "0")}`, nip: nip(n), rank, position, unitId, roles });
const official = (n, position, unitId) =>
  ({ id: `J${n}`, name: `Pejabat Contoh ${String(n).padStart(2, "0")}`, nip: nip(100 + n), rank: "Pembina, IV/a", position, unitId, roles: ["pejabat", "pegawai"] });

/** Front-desk staff: a regular employee who also keeps the guest book of the listed points. */
const guestStaff = (id, n, name, unitId, points) => ({ ...staff(n, "Petugas Tamu Contoh", unitId, ["petugas_tamu", "pegawai"]), id, name, points });

export function createState() {
  const state = {
    minutes: 0, sequences: {}, numbers: [],
    units: [
      { id: "DIN", name: "Dinas Kesehatan Contoh", kind: "dinas", orgLevel: "dinas", code: "DINKES", institutionId: "DIN", parentId: null, address: "Jalan Contoh Nomor 1, Kota Contoh, Provinsi Contoh 00000", contact: "Telepon +62 800 0000 0000, Pos-el dinkes@example.com" },
      { id: "SEK", name: "Sekretariat", kind: "sekretariat", orgLevel: "dinas", code: "SEK", institutionId: "DIN", parentId: "DIN" },
      { id: "BA", name: "Bidang Contoh A", kind: "bidang", orgLevel: "dinas", code: "BID-A", institutionId: "DIN", parentId: "DIN" },
      { id: "BB", name: "Bidang Contoh B", kind: "bidang", orgLevel: "dinas", code: "BID-B", institutionId: "DIN", parentId: "DIN" },
      { id: "PK", name: "Puskesmas Contoh 1", kind: "puskesmas", orgLevel: "puskesmas", code: "PKM-1", institutionId: "PK", parentId: "DIN", areas: ["99.01.01.2001", "99.01.01.2002"], address: "Jalan Contoh Nomor 2, Desa Contoh 1, Provinsi Contoh 00000", contact: "Telepon +62 800 0000 0000" },
      { id: "PT", name: "Pustu Desa Contoh 1", kind: "pustu", orgLevel: "puskesmas", code: "PKM-1-PT", institutionId: "PK", parentId: "PK", areas: ["99.01.01.2001"] },
      { id: "PD", name: "Poskesdes Desa Contoh 2", kind: "poskesdes", orgLevel: "puskesmas", code: "PKM-1-PD", institutionId: "PK", parentId: "PK", areas: ["99.01.01.2002"] },
      { id: "RS", name: "RSUD Pratama Contoh", kind: "rumah_sakit", orgLevel: "rumah_sakit", code: "RSUD", address: "Jalan Contoh Nomor 3, Kota Contoh, Provinsi Contoh 00000", contact: "Telepon +62 800 0000 0000", institutionId: "RS", parentId: "DIN" },
      { id: "RSA", name: "Seksi Pelayanan Contoh", kind: "seksi_rs", orgLevel: "rumah_sakit", code: "RSUD-A", institutionId: "RS", parentId: "RS" },
      { id: "IF", name: "UPTD Instalasi Farmasi Contoh", kind: "instalasi_farmasi", orgLevel: "uptd", code: "IFK", address: "Jalan Contoh Nomor 4, Kota Contoh, Provinsi Contoh 00000", contact: "Telepon +62 800 0000 0000", institutionId: "IF", parentId: "DIN" },
      { id: "LK", name: "UPTD Laboratorium Kesehatan Contoh", kind: "laboratorium_kesehatan", orgLevel: "uptd", code: "LABKES", address: "Jalan Contoh Nomor 5, Kota Contoh, Provinsi Contoh 00000", contact: "Telepon +62 800 0000 0000", institutionId: "LK", parentId: "DIN" }
    ],
    people: [
      staff(1, "Pengelola Program Contoh", "BA"), staff(2, "Pelaksana Contoh", "BA"),
      staff(3, "Analis Contoh", "BA", ["pegawai"], "Penata Muda, III/a"), staff(4, "Pengemudi Contoh", "SEK", ["pegawai"], ""),
      staff(5, "Pranata Contoh", "BB"), staff(6, "Operator Surat Contoh", "SEK", ["operator", "pegawai"]),
      staff(7, "Admin Organisasi Contoh", "SEK", ["admin", "pegawai"]), staff(8, "Auditor Contoh", "SEK", ["auditor"]),
      staff(9, "Analis Kepegawaian Contoh", "SEK", ["admin", "pegawai"]), staff(10, "Bidan Contoh", "PT", ["pegawai"], "Pengatur, II/c"), staff(11, "Pelaksana Seksi Contoh", "RSA"), staff(12, "Pelaksana Farmasi Contoh", "IF"),
      official(1, "Kepala Bidang Contoh A", "BA"), official(2, "Sekretaris Dinas Contoh", "SEK"),
      official(3, "Verifikator Keuangan Contoh", "SEK"), official(4, "Kepala Dinas Contoh", "DIN"),
      official(5, "Kepala Bidang Contoh B", "BB"), official(6, "Kepala Tata Usaha Contoh", "PK"),
      official(7, "Verifikator Keuangan Puskesmas Contoh", "PK"), official(8, "Kepala Puskesmas Contoh", "PK"),
      official(9, "Penanggung Jawab Pustu Contoh", "PT"), official(10, "Penanggung Jawab Poskesdes Contoh", "PD"),
      official(11, "Kepala Seksi Pelayanan Contoh", "RSA"), official(12, "Kepala Subbagian Tata Usaha RSUD Contoh", "RS"), official(13, "Direktur RSUD Contoh", "RS"),
      official(14, "Kepala Subbagian Tata Usaha Farmasi Contoh", "IF"), official(15, "Kepala UPTD Instalasi Farmasi Contoh", "IF"),
      official(16, "Kepala Subbagian Tata Usaha Laboratorium Contoh", "LK"), official(17, "Kepala UPTD Laboratorium Contoh", "LK"),
      official(18, "Kepala Bidang Contoh C", "DIN"), official(19, "Pengelola Keuangan Contoh", "PK"),
      guestStaff("T1", 13, "Petugas Tamu Contoh 01", "SEK", ["TT1", "TT2"]), guestStaff("T2", 14, "Petugas Tamu Contoh 02", "PK", ["TT3"])
    ],
    holders: [
      ["BA", "unit_head", "J1"], ["BB", "unit_head", "J5"], ["DIN", "secretary", "J2"], ["DIN", "finance_verifier", "J3"], ["DIN", "final_approver", "J4"],
      ["PK", "admin_head", "J6"], ["PK", "finance_verifier", "J7"], ["PK", "final_approver", "J8"],
      ["PT", "unit_head", "J9"], ["PD", "unit_head", "J10"], ["RSA", "unit_head", "J11"], ["RS", "finance_verifier", "J12"], ["RS", "final_approver", "J13"],
      ["IF", "admin_head", "J14"], ["IF", "final_approver", "J15"], ["LK", "admin_head", "J16"], ["LK", "final_approver", "J17"],
      ["DIN", "commitment_officer", "J18"], ["PK", "commitment_officer", "J19"], ["RS", "commitment_officer", "J13"], ["IF", "commitment_officer", "J15"], ["LK", "commitment_officer", "J17"]
    ].map(([unitId, roleKey, personId], i) => ({ id: `H${i + 1}`, unitId, roleKey, personId, capacity: "definitive", decree: `CONTOH-SK-${String(i + 1).padStart(2, "0")}`, from: "2027-01-01", to: null, revoked: false })),
    policies: [
      { id: "PL1", orgLevel: "dinas", version: 1, status: "published", effectiveFrom: "2027-01-01", createdBy: "P9", steps: [
        { roleKey: "unit_head", unitSource: "own_unit", condition: "always", isFinal: false }, { roleKey: "secretary", unitSource: "institution", condition: "always", isFinal: false },
        { roleKey: "finance_verifier", unitSource: "institution", condition: "has_cost", isFinal: false }, { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] },
      { id: "PL2", orgLevel: "puskesmas", version: 1, status: "published", effectiveFrom: "2027-01-01", createdBy: "P9", steps: [
        { roleKey: "unit_head", unitSource: "own_unit", condition: "from_subunit", isFinal: false }, { roleKey: "admin_head", unitSource: "institution", condition: "always", isFinal: false }, { roleKey: "finance_verifier", unitSource: "institution", condition: "has_cost", isFinal: false },
        { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] },
      { id: "PL4", orgLevel: "rumah_sakit", version: 1, status: "published", effectiveFrom: "2027-01-01", createdBy: "P9", steps: [
        { roleKey: "unit_head", unitSource: "own_unit", condition: "from_subunit", isFinal: false }, { roleKey: "finance_verifier", unitSource: "institution", condition: "always", isFinal: false },
        { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] },
      { id: "PL5", orgLevel: "uptd", version: 1, status: "published", effectiveFrom: "2027-01-01", createdBy: "P9", steps: [
        { roleKey: "admin_head", unitSource: "institution", condition: "always", isFinal: false }, { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] },
      { id: "PL3", orgLevel: "dinas", version: 2, status: "draft", effectiveFrom: "2027-04-01", createdBy: "P9", steps: [
        { roleKey: "unit_head", unitSource: "own_unit", condition: "always", isFinal: false }, { roleKey: "finance_verifier", unitSource: "institution", condition: "has_cost", isFinal: false },
        { roleKey: "final_approver", unitSource: "institution", condition: "always", isFinal: true }] }
    ],
    templates: [
      { id: "T1", type: "st", version: 1, status: "published", createdBy: "P9", basis: "Perbup 7/2025, Lampiran I" },
      { id: "T2", type: "spd", version: 1, status: "published", createdBy: "P9", basis: "Perbup 7/2025, Lampiran I", signerTitle: "Pejabat Pembuat Komitmen", budgetLabels: ["Instansi", "Akun"] },
      { id: "T3", type: "spd", version: 2, status: "draft", createdBy: "P9", basis: "Perbup 2/2024, Lampiran I", signerTitle: "Pengguna Anggaran/Kuasa Pengguna Anggaran", budgetLabels: ["SKPD", "Kode rekening"] }
    ],
    modes: [
      { unitId: "DIN", mode: "paper", adapter: "none", status: "published", decree: "CONTOH-SK-20", from: "2027-01-01" }, { unitId: "PK", mode: "ssk_sign", adapter: "manual", status: "published", decree: "CONTOH-SK-21", from: "2027-01-01" },
      { unitId: "RS", mode: "paper", adapter: "none", status: "published", decree: "CONTOH-SK-20", from: "2027-01-01" }, { unitId: "IF", mode: "srikandi", adapter: "manual", status: "published", decree: "CONTOH-SK-22", from: "2027-01-01" }, { unitId: "LK", mode: "srikandi", adapter: "manual", status: "published", decree: "CONTOH-SK-22", from: "2027-01-01" }
    ],
    archive: [],
    agendas: [
      { id: "A1", title: "Supervisi imunisasi di Puskesmas Contoh 1", startsOn: "2027-02-08", endsOn: "2027-02-09", time: "08.00", place: "Puskesmas Contoh 1", unitId: "BA", status: "confirmed", createdBy: "P1" },
      { id: "A2", title: "Pertemuan koordinasi program gizi", startsOn: "2027-02-11", endsOn: "2027-02-11", time: "09.00", place: "Aula Contoh", unitId: "BA", status: "proposed", createdBy: "P2" },
      { id: "A3", title: "Pemeriksaan kualitas air di Desa Contoh", startsOn: "2027-02-16", endsOn: "2027-02-16", time: "08.00", place: "Desa Contoh", unitId: "BA", status: "draft", createdBy: "P1" },
      { id: "A4", title: "Pelatihan kader posyandu", startsOn: "2027-02-23", endsOn: "2027-02-24", time: "08.30", place: "Balai Desa Contoh 2", unitId: "BA", status: "confirmed", createdBy: "P1" },
      { id: "A5", title: "Kunjungan lapangan surveilans", startsOn: "2027-02-18", endsOn: "2027-02-18", time: "08.00", place: "Kecamatan Contoh", unitId: "BA", status: "confirmed", createdBy: "P2" },
      { id: "A6", title: "Rapat evaluasi Bidang B", startsOn: "2027-02-10", endsOn: "2027-02-10", time: "13.00", place: "Ruang Rapat Contoh", unitId: "BB", status: "confirmed", createdBy: "P5" },
      { id: "A7", title: "Imunisasi dan timbang balita", startsOn: "2027-02-10", endsOn: "2027-02-10", time: "08.00", place: "Balai Desa Contoh 1", unitId: "PT", status: "confirmed", createdBy: "P10", share: { title: "Timbang balita dan imunisasi", note: "Bawa buku KIA. Mohon siapkan dua meja di balai desa.", place: "Balai Desa Contoh 1", targets: ["99.01.01.2001"], status: "published", reason: null, acks: [{ stakeholderId: "M5", at: 5 }] } },
      { id: "A8", title: "Pemeriksaan jentik berkala", startsOn: "2027-02-12", endsOn: "2027-02-12", time: "07.30", place: "RT 002 Desa Contoh 1", unitId: "PT", status: "confirmed", createdBy: "P10", share: { title: "Pemeriksaan jentik di rumah warga", note: "Petugas berkeliling dan memakai tanda pengenal.", place: "Wilayah RT 002", targets: ["99.01.01.2001.RW001.RT002"], status: "published", reason: null, acks: [] } },
      { id: "A9", title: "Penyuluhan gizi ibu hamil", startsOn: "2027-02-17", endsOn: "2027-02-17", time: "09.00", place: "Balai RW 002", unitId: "PK", status: "confirmed", createdBy: "P10", share: { title: "Penyuluhan gizi", note: "", place: "Balai RW 002", targets: ["99.01.01.2001.RW002"], status: "withdrawn", reason: "Narasumber berhalangan, jadwal baru menyusul.", acks: [] } },
      { id: "A10", title: "Penyelidikan kasus di RT 003", startsOn: "2027-02-05", endsOn: "2027-02-05", time: "08.00", place: "RT 003 Desa Contoh 1", unitId: "PT", status: "confirmed", createdBy: "P10" },
      { id: "A11", title: "Posyandu lansia", startsOn: "2027-02-19", endsOn: "2027-02-19", time: "08.00", place: "Balai Desa Contoh 2", unitId: "PD", status: "confirmed", createdBy: "P10", share: { title: "Posyandu lansia", note: "", place: "Balai Desa Contoh 2", targets: ["99.01.01.2002"], status: "published", reason: null, acks: [] } }
    ].map((a) => ({ description: "", note: null, share: null, ...a })),
    // Region paths use the invented province 99. RW and RT numbers are unique inside a village only.
    regions: [
      ["99", "provinsi", "Provinsi Contoh"], ["99.01", "kabupaten", "Kabupaten Contoh"], ["99.01.01", "kecamatan", "Kecamatan Contoh"],
      ["99.01.01.2001", "desa", "Desa Contoh 1"], ["99.01.01.2001.RW001", "rw", "RW 001"], ["99.01.01.2001.RW001.RT001", "rt", "RT 001"], ["99.01.01.2001.RW001.RT002", "rt", "RT 002"], ["99.01.01.2001.RW001.RT003", "rt", "RT 003"],
      ["99.01.01.2001.RW002", "rw", "RW 002"], ["99.01.01.2001.RW002.RT004", "rt", "RT 004"], ["99.01.01.2001.RW002.RT005", "rt", "RT 005"],
      ["99.01.01.2002", "desa", "Desa Contoh 2"], ["99.01.01.2002.RW001", "rw", "RW 001"], ["99.01.01.2002.RW001.RT001", "rt", "RT 001"]
    ].map(([path, level, name]) => ({ path, level, name })),
    stakeholders: [
      ["Pemantau Program Contoh", "nasional", "", "2027-12-31"], ["Pemantau Provinsi Contoh", "provinsi", "99", "2027-12-31"], ["Perencana Kabupaten Contoh", "kabupaten", "99.01", "2027-12-31"], ["Camat Contoh", "kecamatan", "99.01.01", "2028-12-31"],
      ["Kepala Desa Contoh 1", "desa", "99.01.01.2001", "2028-12-31"], ["Ketua RW 001", "rw", "99.01.01.2001.RW001", "2028-12-31"], ["Ketua RT 002", "rt", "99.01.01.2001.RW001.RT002", "2028-12-31"], ["Ketua RT 005", "rt", "99.01.01.2001.RW002.RT005", "2027-01-15"]
    ].map(([position, level, path, to], i) => ({ id: `M${i + 1}`, name: `Mitra Contoh ${String(i + 1).padStart(2, "0")}`, position, level, path, decree: `CONTOH-SURAT-${String(i + 1).padStart(2, "0")}`, from: "2027-01-01", to, revoked: false })),
    orders: [],
    // Guest book. `desk` is its own clock (09.00); `visitSeq` holds each point's daily sequence.
    desk: { minutes: 60 }, tokenCounter: 0, guestTries: {}, visitSeq: {}, points: [], visits: [], photoViews: []
  };

  seedGuestBook(state);
  for (const id of ["J4", "J8", "J13", "J15"]) state.people.find((p) => p.id === id).certificate = "ISSUE";
  state.people.find((p) => p.id === "J17").certificate = "EXPIRED";

  const daily = (memberId, days) => ({ memberId, component: "daily_allowance", fund: "CONTOH-A", quantity: `${days}.00`, unitLabel: "hari", unitPrice: "100000.00" });
  const transport = (price) => ({ memberId: null, component: "transport", fund: "CONTOH-A", quantity: "1.00", unitLabel: "kali", unitPrice: price });
  const add = (code, createdBy, agendaId, fields) => {
    const agenda = state.agendas.find((a) => a.id === agendaId);
    const order = {
      id: code, code, createdBy, agendaId: agendaId ?? null, unitId: "BA", title: agenda?.title ?? "", basisText: "", taskText: "Melaksanakan kegiatan sesuai agenda.",
      startsOn: agenda?.startsOn ?? "", endsOn: agenda?.endsOn ?? "", agendaDates: agenda ? [agenda.startsOn, agenda.endsOn] : null,
      members: [], destinations: [], costs: [], departFrom: "Kantor Dinas Kesehatan Contoh", transportMode: "Kendaraan dinas", status: "draft", rounds: [], documents: [], events: [], ...fields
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

  // Waits for the finance verifier, with a cost line that does not fit the task: six days of daily allowance for a one-day task (UXT-013).
  run(add("ST-5MWQD", "P1", null, { title: "Pendataan sarana posyandu", basisText: "Rencana kerja bidang, contoh 08", taskText: "Mendata sarana posyandu di satu desa selama satu hari.", startsOn: "2027-02-26", endsOn: "2027-02-26", members: members("P5"), destinations: [{ place: "Desa Contoh 6", arriveOn: "2027-02-26", leaveOn: "2027-02-26" }], costs: [daily("P5", 6), transport("150000.00")] }), ["J1", "J2"]);

  const village = add("ST-8CWMU", "P10", null, { unitId: "PT", title: "Pembinaan kader posyandu", basisText: "Rencana kerja puskesmas, contoh 06", taskText: "Membina kader posyandu di dua desa.", startsOn: "2027-01-26", endsOn: "2027-01-27", members: members("P10"), departFrom: "Puskesmas Contoh 1", destinations: [{ place: "Balai Desa Contoh 1", arriveOn: "2027-01-26", leaveOn: "2027-01-26" }, { place: "Balai Desa Contoh 2", arriveOn: "2027-01-27", leaveOn: "2027-01-27" }], costs: [daily("P10", 2)] });
  run(village, ["J9", "J6", "J7", "J8"]);
  issueDocuments(state, village, "P6", "2027-01-25");

  run(add("ST-5XPRA", "P10", "A7", { unitId: "PT", taskText: "Menimbang balita dan memberi imunisasi sesuai jadwal.", members: members("P10") }), []);

  run(add("ST-2HNVE", "P12", null, { unitId: "IF", title: "Penghitungan stok obat di puskesmas", basisText: "Jadwal pemeriksaan stok, contoh 07", taskText: "Mencocokkan stok fisik dan catatan.", startsOn: "2027-02-09", endsOn: "2027-02-09", members: members("P12"), destinations: [{ place: "Puskesmas Contoh 1", arriveOn: "2027-02-09", leaveOn: "2027-02-09" }] }), ["J14", "J15"]);

  // OD-07: this order has waited for its final approver since Wednesday 27 January, past the 2-working-day limit.
  backdate(state.orders.find((o) => o.code === "ST-8HDPL"), 7157);

  return state;
}

/** Moves every recorded time of an order earlier by the given minutes, so a seeded wait can be old. */
function backdate(order, minutes) {
  for (const e of order.events) e.at -= minutes;
  for (const r of order.rounds) for (const s of r.steps) if (s.openedAt !== undefined) s.openedAt -= minutes;
}

/** Three points on three levels. The tokens are invented. Only a digest of a point's password is kept, as in the product. */
const DESK_PHRASE_FOR_TESTS = "contoh123"; // synthetic test value for the DIN lobby; documented in design/prototype/README.md
function seedGuestBook(state) {
  const point = (fields) => state.points.push({ qrVersion: 1, active: true, qrOn: true, passwordOn: false, passwordDigest: null, passwordSetAt: null, signatureRequired: false, askIdType: false, askHeadcount: false, notifyHost: true, hoursFrom: "", hoursTo: "", ...fields });
  point({ id: "TT1", token: "k7m3q9", name: "Lobi Dinas Kesehatan Contoh", unitId: "DIN", location: "Lobi lantai 1, Jalan Contoh Nomor 1", passwordOn: true, passwordDigest: digestPhrase(DESK_PHRASE_FOR_TESTS), passwordSetAt: "2027-01-25", signatureRequired: true, askIdType: true, askHeadcount: true, hoursFrom: "07:30", hoursTo: "16:00" });
  point({ id: "TT2", token: "b4x8t2", name: "Ruang Bidang Contoh A", unitId: "BA", location: "Ruang tamu Bidang Contoh A, lantai 2" });
  point({ id: "TT3", token: "p6z1w5", name: "Pendaftaran tamu Puskesmas Contoh 1", unitId: "PK", location: "Meja depan Puskesmas Contoh 1", qrOn: false, signatureRequired: true, notifyHost: false });
  // A 1x1 PNG stands in for the canvas data URL of a real signature; the page draws the strokes.
  const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const scribble = [[[40, 150], [110, 40], [180, 160], [260, 50], [340, 150], [430, 60]]];
  const visit = (pointId, no, fields) => {
    const key = `${pointId}/${fields.date ?? TODAY}`;
    state.visitSeq[key] = Math.max(state.visitSeq[key] ?? 0, no);
    state.visits.push({
      id: `V${state.visits.length + 1}`, pointId, no, date: TODAY, position: "", hostId: null, hostText: "", leftAt: null, headcount: null, idType: null, strokes: [], signature: null, delegated: false, consent: true, channel: "staff", status: "onsite", reason: null, photo: { by: fields.channel === "qr" ? "guest" : "staff", deleted: false }, ...fields,
      history: fields.history ?? [{ at: fields.arrivedAt, who: fields.channel === "qr" ? "Tamu (QR)" : "Petugas Tamu Contoh 01", summary: fields.channel === "qr" ? "Diisi sendiri lewat QR" : "Dicatat petugas" }]
    });
  };
  visit("TT1", 1, { arrivedAt: "08.10", name: "Tamu Contoh 01", org: "Instansi Contoh A", position: "Staf", phone: "089900000001", kind: "Koordinasi atau rapat", purpose: "Koordinasi jadwal supervisi", unitId: "DIN", hostId: "J4", leftAt: "08.50", status: "done", headcount: 1, idType: "KTP", strokes: scribble, signature: PIXEL });
  visit("TT1", 2, { arrivedAt: "08.20", name: "Tamu Contoh 02", org: "Instansi Contoh B", position: "Pengurus", phone: "089900000002", kind: "Antar surat atau barang", purpose: "Mengantar surat undangan", unitId: "DIN", hostText: "Bagian umum", status: "unrecorded", headcount: 1, idType: "Tidak ada", strokes: scribble, signature: PIXEL, history: [{ at: "08.20", who: "Petugas Tamu Contoh 01", summary: "Dicatat petugas" }, { at: "17.00", who: "Sistem (simulasi)", summary: "Pulang tidak tercatat" }] });
  visit("TT1", 3, { arrivedAt: "08.35", name: "Tamu Contoh 03", org: "Instansi Contoh A", position: "Kepala seksi", phone: "089900000003", kind: "Konsultasi", purpose: "Konsultasi penyusunan laporan", unitId: "DIN", hostId: "J2", channel: "qr", headcount: 2, idType: "KTP", strokes: scribble, signature: PIXEL });
  visit("TT1", 4, { arrivedAt: "08.40", name: "Tamu Contoh 04", org: "Instansi Contoh C", phone: "089900000004", kind: "Layanan administrasi", purpose: "Mengurus surat keterangan", unitId: "DIN", hostText: "Belum tahu", status: "cancelled", reason: "Salah catat, tamu yang sama sudah tercatat nomor 3.", headcount: 1, idType: "Tidak ada", delegated: true, history: [{ at: "08.40", who: "Petugas Tamu Contoh 01", summary: "Dicatat petugas" }, { at: "08.45", who: "Petugas Tamu Contoh 01", summary: "Dibatalkan", reason: "Salah catat, tamu yang sama sudah tercatat nomor 3." }] });
  visit("TT2", 1, { arrivedAt: "08.15", name: "Tamu Contoh 05", org: "Instansi Contoh C", position: "Analis", phone: "089900000005", kind: "Kunjungan kerja atau monitoring", purpose: "Monitoring program imunisasi", unitId: "BA", hostId: "P1", channel: "qr" });
  visit("TT2", 2, { date: "2027-01-29", arrivedAt: "10.30", name: "Tamu Contoh 06", org: "Instansi Contoh D", phone: "089900000006", kind: "Koordinasi atau rapat", purpose: "Rapat koordinasi bidang", unitId: "BA", hostId: "J1", leftAt: "11.45", status: "done", photo: { by: "staff", deleted: true } });
  visit("TT3", 1, { arrivedAt: "08.05", name: "Tamu Contoh 07", org: "Instansi Contoh E", position: "Pengawas", phone: "089900000007", kind: "Kunjungan kerja atau monitoring", purpose: "Pemeriksaan mutu layanan", unitId: "PK", hostId: "J8", strokes: scribble, signature: PIXEL });
  visit("TT3", 2, { date: "2027-01-29", arrivedAt: "09.25", name: "Tamu Contoh 08", org: "Instansi Contoh F", phone: "089900000008", kind: "Lainnya", purpose: "Mengambil formulir", unitId: "PK", hostText: "Petugas pendaftaran", leftAt: "09.40", status: "done", delegated: true });
}
