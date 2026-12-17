#!/usr/bin/env bun
/**
 * check-prototype.mjs — drive the clickable prototype in a real browser.
 *
 *   bun run ssk:prototype:check [--shots <directory>]
 *
 * Walks the usability tasks of docs/ssk/ux.md, then scans every screen
 * with axe (WCAG 2.2 AA tags) in both themes at 1280 and 360 pixels, and
 * looks for horizontal overflow and a missing or second h1. A pass says the
 * page works; it says nothing about whether staff understand it.
 * CHROME_PATH names a browser when Playwright has none installed.
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dir, "../..");
const fromStorefront = createRequire(join(root, "apps/storefront/package.json"));
const { chromium } = fromStorefront("@playwright/test");
const { default: AxeBuilder } = fromStorefront("@axe-core/playwright");
const flag = process.argv.indexOf("--shots");
const shots = flag === -1 ? null : resolve(process.argv[flag + 1]);
if (shots) mkdirSync(shots, { recursive: true });
const url = pathToFileURL(join(root, "design/prototype/index.html")).href;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const shoot = (page, name, fullPage = true) => (shots ? page.screenshot({ path: join(shots, `${name}.png`), fullPage }) : undefined);
const problems = [];
const open = async (width, height = 800) => { const ctx = await browser.newContext({ viewport: { width, height } }); const p = await ctx.newPage(); p.on("pageerror", (e) => problems.push("pageerror " + e.message)); p.on("console", (m) => m.type() === "error" && problems.push("console " + m.text())); await p.goto(url); return p; };
const as = (p, id) => p.selectOption("[data-change=persona]", id);
const nav = (p, hash) => p.evaluate((h) => { location.hash = h; }, hash).then(() => p.waitForTimeout(40));
const step = async (name, fn) => { try { await fn(); console.log("ok  ", name); } catch (e) { problems.push(`${name}: ${e.message.split("\n")[0]}`); console.log("FAIL", name, e.message.split("\n").slice(0, 3).join(" | ")); } };
const has = async (p, text) => { for (let i = 0; i < 30; i++) { if ((await p.locator("#app").innerText()).includes(text) || (await p.locator("#toast").innerText()).includes(text)) return; await p.waitForTimeout(50); } throw new Error(`missing text: ${text}`); };

const p = await open(1280); p.setDefaultTimeout(3000);
await step("UXT-001 ST from agenda, 2 people, cost", async () => {
  await nav(p, "/agenda/A4"); await p.getByRole("button", { name: "Buat Surat Tugas" }).click();
  await p.getByRole("button", { name: "Lanjut" }).click(); await has(p, "Isi uraian tugas.");
  await p.getByLabel("Uraian tugas").fill("Melatih kader posyandu."); await p.getByRole("button", { name: "Lanjut" }).click();
  await p.locator("#staff").pressSequentially("Pegawai Contoh 03"); await p.getByRole("button", { name: "Tambah Pegawai Contoh 03" }).click();
  await p.getByRole("button", { name: "Lanjut" }).click(); await p.getByRole("button", { name: "Lanjut" }).click();
  await p.getByRole("button", { name: "Tambah biaya" }).click(); await p.getByLabel("Harga satuan (Rp)").fill("350.000"); await p.getByRole("button", { name: "Lanjut" }).click();
  await has(p, "Rp 350.000,00"); await has(p, "Verifikator keuangan"); await shoot(p, "review-step");
  await p.getByRole("button", { name: "Ajukan", exact: true }).click(); await has(p, "Menunggu kepala bidang");
});
await step("UXT-002 find who holds it", async () => { await nav(p, "/st/ST-7K3QF"); await has(p, "Menunggu sekretaris dinas"); });
await step("TST-010-1 funded overlap blocks", async () => {
  await nav(p, "/st"); await p.getByRole("button", { name: "Buat Surat Tugas" }).click();
  await p.getByLabel("Perihal", { exact: true }).fill("Tugas lain"); await p.getByLabel("Uraian tugas").fill("Tugas lain"); await p.getByLabel("Dasar penugasan").fill("Undangan contoh"); await p.getByLabel("Tanggal mulai").fill("2027-02-24"); await p.getByLabel("Tanggal selesai").fill("2027-02-25");
  for (const _ of [1, 2]) await p.getByRole("button", { name: "Lanjut" }).click();
  await p.getByLabel("Tempat", { exact: true }).fill("Desa Contoh 9"); await p.getByRole("button", { name: "Lanjut" }).click();
  await p.getByRole("button", { name: "Tambah biaya" }).click(); await p.getByLabel("Harga satuan (Rp)").fill("100000"); await p.getByRole("button", { name: "Lanjut" }).click();
  await has(p, "Tanggal bentrok"); if (await p.getByRole("button", { name: "Ajukan", exact: true }).isEnabled()) throw new Error("submit enabled");
});
await step("UXT-004 fix and resubmit", async () => {
  await nav(p, "/st/ST-9QWEH/ubah"); await has(p, "Dikembalikan sekretaris dinas"); await p.getByRole("button", { name: "3 Tujuan" }).click(); await p.getByRole("button", { name: "Tambah tujuan" }).click();
  await p.locator("#place-1").fill("Desa Contoh 5"); await p.getByRole("button", { name: "Lanjut" }).click(); await p.getByRole("button", { name: "Lanjut" }).click(); await p.getByRole("button", { name: "Ajukan ulang" }).click(); await has(p, "putaran 2");
});
await step("TST-020-2 changed parts are marked", async () => { await as(p, "J1"); await nav(p, "/persetujuan/ST-9QWEH"); await has(p, "Berubah"); await shoot(p, "review-desktop"); });
await step("UXT-005 issue and upload", async () => {
  await as(p, "P6"); await nav(p, "/dokumen/ST-4BTZN"); await p.getByRole("button", { name: "Terbitkan dan beri nomor" }).click(); await has(p, "CONTOH/ST/002/BID-A/2027");
  await p.locator("input[type=file]").first().setInputFiles({ name: "salah.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") }); await has(p, "bukan PDF");
  await p.locator("input[type=file]").first().setInputFiles({ name: "pindai.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 x") }); await has(p, "Ditandatangani"); await shoot(p, "documents");
  await p.getByRole("link", { name: "Pratinjau cetak" }).first().click(); await has(p, "SURAT TUGAS"); await shoot(p, "print");
});
const pages = async (hash) => { await nav(p, hash); return (await p.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g).length; };
await step("TST-049-1 and TST-049-2 sheets follow the regency form and fit A4", async () => {
  if (await pages("/cetak/ST-8CWMU/ST-8CWMU-st-all") !== 1) throw new Error("duty letter is not one page");
  for (const text of ["Puskesmas Contoh 1", "MEMERINTAHKAN:", "Pangkat/gol", "Kepala Puskesmas Contoh 1,", "Kode QR"]) if (!(await p.locator(".paper").innerText()).toLowerCase().includes(text.toLowerCase())) throw new Error(`missing: ${text}`);
  if (await pages("/cetak/ST-8CWMU/ST-8CWMU-spd-P10") !== 2) throw new Error("travel letter is not two pages");
  for (const text of ["Pejabat Pembuat Komitmen", "Lembar ke", "Tingkat biaya", "VIII.", "PERHATIAN"]) await has(p, text);
  if (/Rp/.test(await p.locator("main").innerText())) throw new Error("an amount is printed");
});
await step("nothing on a sheet is cut off, four travellers included", async () => {
  for (const hash of ["/cetak/ST-6VJKM/ST-6VJKM-st-all", "/cetak/ST-8CWMU/ST-8CWMU-st-all", "/cetak/ST-8CWMU/ST-8CWMU-spd-P10"]) {
    await nav(p, hash); await p.emulateMedia({ media: "print" });
    if (hash.endsWith("all")) await p.evaluate(() => { const item = document.querySelector(".clause li dl").closest("li"); while (item.parentElement.children.length < 4) item.parentElement.append(item.cloneNode(true)); });
    // The signature block is last: the space left below it, in millimetres. The slanted watermark is not content.
    const left = await p.evaluate(() => [...document.querySelectorAll(".paper")].map((x) => Math.round((x.getBoundingClientRect().bottom - x.querySelector(".foot").getBoundingClientRect().bottom) / 3.78))); await p.emulateMedia({ media: null });
    console.log(`     space below the signature: ${left.join(", ")} mm`);
    if (left.some((mm) => mm < 10)) throw new Error("too close to the edge");
  }
});
await step("the print styles stay on the sheet", async () => { await as(p, "P1"); await nav(p, "/agenda-baru"); const card = await p.evaluate(() => { const s = getComputedStyle(document.querySelector("form.card")); return [s.borderTopColor, parseFloat(s.fontSize)]; }); if (card[0] === "rgb(17, 17, 17)" || card[1] < 15) throw new Error(`form looks like paper: ${card}`); await as(p, "P6"); });
await step("operator sees no amounts", async () => { await nav(p, "/st/ST-7K3QF"); const t = await p.locator("main").innerText(); if (/Rp \d/.test(t)) throw new Error("amount visible"); });
await step("UXT-006 assign Plh", async () => {
  await as(p, "P7"); await nav(p, "/pejabat-baru"); await p.getByRole("button", { name: "Tetapkan", exact: true }).click(); await has(p, "Periksa 3 isian");
  await p.getByLabel("Pegawai yang ditunjuk").selectOption("J5"); await p.getByLabel("Nomor keputusan").fill("CONTOH-SPT-07"); await p.getByLabel("Sampai").fill("2027-02-03"); await p.getByRole("button", { name: "Tetapkan", exact: true }).click();
  // SOP-002 step 4: the password is asked again. Cancel assigns nothing, an empty password is refused, then the holder is registered.
  if (!(await p.locator("dialog").innerText()).includes("Masukkan kata sandi sekali lagi")) throw new Error("no password prompt"); await p.locator("dialog").getByRole("button", { name: "Batal" }).click(); await nav(p, "/pejabat"); if ((await p.locator("main").innerText()).includes("CONTOH-SPT-07")) throw new Error("cancel assigned a holder");
  await nav(p, "/pejabat-baru"); await p.getByLabel("Pegawai yang ditunjuk").selectOption("J5"); await p.getByLabel("Nomor keputusan").fill("CONTOH-SPT-07"); await p.getByLabel("Sampai").fill("2027-02-03"); await p.getByRole("button", { name: "Tetapkan", exact: true }).click();
  await p.locator("dialog").getByRole("button", { name: "Tetapkan" }).click(); if (!(await p.locator("dialog #reauth-error").innerText()).includes("Masukkan kata sandi")) throw new Error("an empty password is accepted");
  await p.locator("dialog #reauth").fill("kata-sandi-contoh"); await p.locator("dialog").getByRole("button", { name: "Tetapkan" }).click(); await has(p, "Plh"); await has(p, "CONTOH-SPT-07");
});
await step("UXT-013 the finance verifier returns a cost that does not fit", async () => {
  await as(p, "J3"); await nav(p, "/persetujuan/ST-5MWQD"); await has(p, "Pendataan sarana posyandu"); await has(p, "Verifikator keuangan");
  await p.getByRole("button", { name: "Kembalikan" }).click(); await p.locator("dialog").getByRole("button", { name: "Kembalikan" }).click(); await p.locator("dialog #reason").fill("Uang harian enam hari untuk tugas satu hari. Sesuaikan volumenya."); await p.locator("dialog").getByRole("button", { name: "Kembalikan" }).click(); await has(p, "ST-5MWQD: Dikembalikan");
  await as(p, "P1"); await nav(p, "/st/ST-5MWQD/ubah"); await has(p, "Uang harian enam hari untuk tugas satu hari");
});
await step("the reviewer sees that the order outlasts its agenda", async () => { await as(p, "J1"); await nav(p, "/persetujuan/ST-2M9XA"); await has(p, "Lebih lama dari agendanya"); });
await step("OD-07 a late approval is marked in the queue and on Beranda, and nothing offers an urgent path", async () => {
  await as(p, "J4"); await nav(p, "/persetujuan"); await has(p, "Rapat koordinasi lintas sektor"); await has(p, "Terlambat"); await shoot(p, "queue-late");
  await nav(p, "/beranda"); await has(p, "Terlambat");
  await as(p, "J1"); await nav(p, "/persetujuan"); await has(p, "Menunggu sejak");
  if ((await p.locator("#app").innerText()).includes("Terlambat")) throw new Error("a fresh step is marked late");
  for (const who of ["J1", "J4", "P7"]) for (const hash of ["/beranda", "/persetujuan", "/alur"]) { await as(p, who); await nav(p, hash); if (/mendesak/i.test(await p.locator("#app").innerText())) throw new Error(`urgent wording on ${hash} for ${who}`); }
  await as(p, "P7"); await nav(p, "/alur"); await has(p, "Batas tunggu: 2 hari kerja");
});
await step("revoke by final approver voids numbers", async () => { await as(p, "J4"); await nav(p, "/dokumen/ST-6VJKM"); await p.getByRole("button", { name: "Cabut dokumen" }).click(); await p.locator("dialog").getByRole("button", { name: "Cabut dokumen" }).click(); await p.locator("dialog #reason").fill("Tanggal pelaksanaan salah cetak"); await p.locator("dialog").getByRole("button", { name: "Cabut dokumen" }).click(); await nav(p, "/buku-nomor"); await has(p, "Batal"); });
await step("policy draft without a secretary still needs the final step", async () => { await as(p, "P7"); await nav(p, "/alur"); await p.getByRole("button", { name: "Terbitkan versi ini" }).click(); await p.locator("dialog").getByRole("button", { name: "Terbitkan" }).click(); await has(p, "diterbitkan"); });

await step("TST-040-1 an order from a pustu waits for its leader first", async () => { await as(p, "P10"); await nav(p, "/st/ST-5XPRA"); await has(p, "Menunggu penanggung jawab pustu"); await has(p, "Dilewati, tidak berbiaya"); await as(p, "J9"); await nav(p, "/persetujuan/ST-5XPRA"); await p.getByRole("button", { name: "Setujui" }).click(); await as(p, "J6"); await has(p, "Imunisasi dan timbang balita"); });
await step("UXT-010 the operator records a SRIKANDI number", async () => {
  await as(p, "P6"); await nav(p, "/srikandi"); await p.getByRole("link", { name: "Penghitungan stok obat di puskesmas" }).click(); await has(p, "Kode klasifikasi"); await shoot(p, "srikandi");
  await p.getByRole("button", { name: "Simpan nomor" }).click(); await has(p, "Isi nomor dari SRIKANDI."); await p.getByLabel("Nomor dari SRIKANDI").fill("SRIKANDI-CONTOH-7"); await p.getByRole("button", { name: "Simpan nomor" }).click(); await has(p, "Sudah tercatat"); await has(p, "SRIKANDI-CONTOH-7");
  await as(p, "P7"); await nav(p, "/jalur"); await has(p, "Belum tersambung"); await shoot(p, "modes");
});
await step("UXT-007 tell two RT, name who else sees it", async () => {
  await as(p, "J9"); await nav(p, "/bagikan/A10"); await p.getByRole("button", { name: "Bagikan", exact: true }).click(); await has(p, "Periksa 4 isian");
  await p.getByLabel("Judul untuk warga").fill("Kunjungan petugas kesehatan"); await p.getByLabel("Tempat").fill("Balai RW 001");
  await p.locator('[value="99.01.01.2001.RW001.RT002"]').check(); await p.locator('[value="99.01.01.2001.RW001.RT003"]').check(); await has(p, "Wilayahnya sempit"); await has(p, "Ketua RW 001"); await shoot(p, "share-form");
  await p.getByLabel(/tidak mengungkap/).check(); await p.getByRole("button", { name: "Bagikan", exact: true }).click(); await has(p, "Sudah diterima oleh 0"); await shoot(p, "share-panel");
});
await step("TST-047 a partner reaches no internal screen", async () => {
  await as(p, "M5"); for (const path of ["beranda", "st", "st/ST-7K3QF", "agenda/A7", "dokumen", "mitra", "persetujuan", "buku-tamu", "buku-tamu/V1", "rekap-tamu", "titik-tamu"]) { await nav(p, "/" + path); await has(p, "Data tidak ditemukan"); }
  await nav(p, "/jadwal"); const t = await p.locator("#app main").innerText(); if (/Penyelidikan kasus|Bidan|Rp /.test(t)) throw new Error("internal data visible");
});
await step("partner without the right level or after its end date", async () => { await as(p, "M2"); await has(p, "Rekap kegiatan"); await nav(p, "/jadwal"); await has(p, "Data tidak ditemukan"); await as(p, "M8"); await has(p, "sudah berakhir"); });
await step("TST-046-2 an access without an end date is refused", async () => {
  await as(p, "P7"); await nav(p, "/mitra-baru"); await p.getByLabel("Nama", { exact: true }).fill("Mitra Contoh 09"); await p.getByLabel("Jabatan").fill("Ketua RT 003"); await p.getByLabel("Jenjang").selectOption("rt"); await p.getByLabel("Wilayah").selectOption("99.01.01.2001.RW001.RT003"); await p.getByLabel("Nomor surat").fill("CONTOH-SURAT-09");
  await p.getByRole("button", { name: "Beri akses" }).click(); await has(p, "Tanggal akhir wajib diisi."); await p.getByLabel("Sampai").fill("2029-12-31"); await p.getByRole("button", { name: "Beri akses" }).click(); await has(p, "Ketua RT 003");
});

const rowHas = async (page, name, text) => { for (let i = 0; i < 30; i++) { if ((await page.locator("tr", { hasText: name }).first().innerText()).includes(text)) return; await page.waitForTimeout(50); } throw new Error(`row ${name} lacks ${text}`); };
const BOOK_COLUMNS = ["No.", "Hari/Tanggal", "Waktu Datang", "Nama Tamu", "Instansi/Asal", "Jabatan", "Nomor HP/WA", "Keperluan/Kegiatan", "Pejabat/Pegawai yang Dituju", "Waktu Pulang", "Tanda Tangan"];
await step("UXT-011 front desk records a guest and checks them out", async () => {
  await as(p, "T1"); await nav(p, "/buku-tamu-baru"); await p.getByRole("button", { name: "Simpan catatan tamu" }).click(); await has(p, "Periksa 10 isian"); await has(p, "Ambil foto tamu. Foto wajib");
  await p.getByLabel("Nama tamu").fill("Tamu Contoh 09"); await p.getByLabel("Instansi atau asal").fill("Instansi Contoh G"); await p.getByLabel("Nomor HP atau WA").fill("0899-0000-0009");
  await p.getByLabel("Jenis keperluan").selectOption("Konsultasi"); await p.getByLabel("Keperluan atau kegiatan").fill("Konsultasi program imunisasi"); await p.getByLabel("Nama yang dituju").fill("Belum tahu");
  await p.getByLabel("Jenis identitas yang diperlihatkan").selectOption("KTP"); await p.getByLabel("Tanda tangan diwakili petugas").check(); await p.getByLabel("Tamu setuju datanya dicatat").check();
  // The photo is required: a camera that cannot be used blocks the record, and no daily number is spent on the refusal.
  await p.getByRole("button", { name: "Kamera tidak dapat dipakai (simulasi)" }).click(); await has(p, "tamu belum dapat dicatat");
  await p.getByRole("button", { name: "Simpan catatan tamu" }).click(); await has(p, "tamu belum dapat dicatat"); if (await p.getByText("Tamu dicatat.").count()) throw new Error("a visit was saved without a photo");
  await p.getByRole("button", { name: "Ambil foto", exact: true }).click(); await has(p, "Ambil ulang foto");
  await p.getByRole("button", { name: "Simpan catatan tamu" }).click(); await has(p, "Tamu dicatat. Nomor kunjungan 5."); await rowHas(p, "Tamu Contoh 09", "Di lokasi"); await shoot(p, "buku-tamu");
  const masked = await p.locator("tr", { hasText: "Tamu Contoh 09" }).innerText(); if (!masked.includes("0899****0009") || masked.includes("0899-0000-0009")) throw new Error("the list does not mask the phone number");
  await p.getByRole("button", { name: "Catat pulang Tamu Contoh 09" }).click(); await rowHas(p, "Tamu Contoh 09", "Selesai");
});
await step("a visit is corrected and cancelled with a reason, and the history says who", async () => {
  await p.locator("tr", { hasText: "Tamu Contoh 09" }).getByRole("link", { name: "Tamu Contoh 09" }).click(); await has(p, "0899-0000-0009"); await has(p, "Riwayat perubahan");
  await p.getByRole("link", { name: "Koreksi" }).click(); await p.getByLabel("Alasan koreksi").fill("pendek"); await p.getByRole("button", { name: "Simpan koreksi" }).click(); await has(p, "Periksa");
  await p.getByLabel("Jabatan").fill("Kepala seksi"); await p.getByLabel("Alasan koreksi").fill("Jabatan tamu tertulis salah."); await p.getByRole("button", { name: "Simpan koreksi" }).click(); await has(p, "Dikoreksi: jabatan");
  await p.getByRole("button", { name: "Batalkan kunjungan" }).click(); await p.locator("dialog #reason").fill("Dobel"); await p.locator("dialog").getByRole("button", { name: "Batalkan kunjungan" }).click(); if (!(await p.locator("dialog #reason-error").innerText()).includes("Tulis alasan")) throw new Error("a short reason is accepted");
  await p.locator("dialog #reason").fill("Tamu yang sama sudah tercatat."); await p.locator("dialog").getByRole("button", { name: "Batalkan kunjungan" }).click(); await has(p, "Dibatalkan");
});
await step("a pejabat sees the mask and no signature; the auditor reads without actions", async () => {
  await as(p, "J1"); await nav(p, "/buku-tamu/V5"); await has(p, "0899****0005"); if (/0899-0000-0005/.test(await p.locator("main").innerText())) throw new Error("full phone shown to an official");
  await nav(p, "/buku-tamu/V3"); await has(p, "Data tidak ditemukan"); await as(p, "J4"); await nav(p, "/buku-tamu/V1"); await has(p, "0899****0001"); await has(p, "Hanya terlihat oleh petugas tamu");
  await as(p, "P8"); await nav(p, "/buku-tamu/V1"); await has(p, "0899-0000-0001"); if (await p.getByRole("button", { name: "Batalkan kunjungan" }).count()) throw new Error("the auditor can cancel");
  await as(p, "P1"); await nav(p, "/buku-tamu"); await has(p, "Data tidak ditemukan"); await nav(p, "/beranda"); await has(p, "Tamu untuk Anda"); await has(p, "Tamu Contoh 05");
  const home = await p.locator("main").innerText(); if (/0899/.test(home)) throw new Error("a phone number on the host's home page");
});
await step("a guest photo is opened only by the front desk, the auditor and the employee visited, and each opening is recorded", async () => {
  await as(p, "J4"); await nav(p, "/beranda"); await p.getByRole("button", { name: "Lihat foto Tamu Contoh 01" }).click(); await has(p, "Pembukaan foto ini dicatat"); if ((await p.locator("main svg[aria-label='Foto Tamu Contoh 01']").count()) !== 1) throw new Error("the host does not see the photo");
  await as(p, "J1"); await nav(p, "/buku-tamu/V5"); await has(p, "Hanya terlihat oleh petugas tamu, auditor, dan pegawai yang dituju"); if (await p.getByRole("button", { name: "Lihat foto" }).count()) throw new Error("an official who is not the host can open the photo");
  await nav(p, "/buku-tamu"); if (await p.locator("main svg[aria-label^='Foto']").count()) throw new Error("a photo in the list");
  await as(p, "P1"); await nav(p, "/beranda"); await has(p, "Tamu Contoh 05"); await p.getByRole("button", { name: "Lihat foto Tamu Contoh 05" }).click(); await has(p, "Pembukaan foto ini dicatat");
  await as(p, "T1"); await nav(p, "/buku-tamu/V1"); await has(p, "Pembukaan foto"); await has(p, "Pejabat Contoh 04"); await p.getByRole("button", { name: "Lihat foto" }).click(); await has(p, "Pembukaan foto ini dicatat");
  await nav(p, "/buku-tamu/V6"); await has(p, "Foto sudah dihapus sesuai masa simpan");
  await as(p, "P8"); await nav(p, "/buku-tamu/V1"); await p.getByRole("button", { name: "Lihat foto" }).click(); await has(p, "Pembukaan foto ini dicatat");
  await as(p, "T1"); await nav(p, "/rekap-tamu/cetak"); await has(p, "Foto tamu tidak pernah ikut tercetak"); if (await p.locator("main svg[aria-label^='Foto']").count()) throw new Error("a photo in the printed book");
});
await step("the guest book prints on A4 landscape in the owner's column order", async () => {
  await as(p, "T1"); await nav(p, "/rekap-tamu"); await has(p, "Menurut jenis keperluan"); await p.getByRole("button", { name: "Unduh CSV (simulasi)" }).click(); await has(p, "hanya simulasi");
  await nav(p, "/rekap-tamu/cetak"); const head = await p.locator(".book-sheet thead th").allInnerTexts(); if (head.join("|") !== BOOK_COLUMNS.join("|")) throw new Error(`columns: ${head.join("|")}`);
  await has(p, "0899-0000-0001");
  const pdf = (await p.pdf({ preferCSSPageSize: true })).toString("latin1"), box = pdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/); if (!box || !(Number(box[1]) > Number(box[2]))) throw new Error(`not landscape: ${box?.slice(1)}`);
  await as(p, "J4"); await nav(p, "/rekap-tamu/cetak"); await has(p, "0899****0001"); if (/0899-0000-0001/.test(await p.locator("main").innerText())) throw new Error("an official printed a full phone number");
});

const m = await open(360, 740); m.setDefaultTimeout(3000);
await step("UXT-008 an RT head reads and acknowledges from a phone", async () => {
  await as(m, "M7"); await shoot(m, "m-partner"); await m.getByRole("link", { name: "Buka Timbang balita dan imunisasi" }).click(); await has(m, "10 Februari 2027"); await m.getByRole("button", { name: "Sudah saya terima" }).click(); await has(m, "Sudah Anda terima"); await shoot(m, "m-partner-detail");
});
await step("UXT-009 the head signs from a phone, and the code proves it without names", async () => {
  await as(m, "J8"); await has(m, "menunggu tanda tangan elektronik"); await nav(m, "/tandatangan/ST-8CWMU"); await m.getByRole("button", { name: "Minta kode OTP" }).click(); await has(m, "Simulasi"); await shoot(m, "m-sign");
  await m.getByLabel("Kode OTP").fill("12"); await m.getByRole("button", { name: "Tandatangani", exact: true }).click(); await has(m, "Isi enam angka"); await m.getByLabel("Kode OTP").fill("482913"); await m.getByRole("button", { name: "Tandatangani", exact: true }).click(); await has(m, "Ditandatangani dan diverifikasi");
  await nav(m, "/dokumen/ST-8CWMU"); await m.getByRole("link", { name: "Cek keaslian" }).click(); await has(m, "Sah"); const t = await m.locator("main").innerText(); if (/Pegawai Contoh|Balai Desa|posyandu/.test(t)) throw new Error("the public page names a person, a place or a task"); await shoot(m, "m-verify");
});
await step("UXT-003 return from a phone", async () => {
  await as(m, "J1"); await nav(m, "/persetujuan"); await shoot(m, "m-queue", false); await m.getByRole("link", { name: /surveilans/ }).click(); await m.getByRole("button", { name: "Setujui" }).waitFor(); await shoot(m, "m-review", false);
  await m.getByRole("button", { name: "Kembalikan" }).click(); await m.locator("dialog").getByRole("button", { name: "Kembalikan" }).click(); await m.locator("dialog #reason").fill("Agenda hanya satu hari, perbaiki tanggal selesai."); await shoot(m, "m-dialog", false); await m.locator("dialog").getByRole("button", { name: "Kembalikan" }).click(); await has(m, "ST-2M9XA: Dikembalikan");
});

const pad = async (page) => { const canvas = page.locator("canvas.sign-pad"); await canvas.scrollIntoViewIfNeeded(); const b = await canvas.boundingBox(); await page.mouse.move(b.x + 20, b.y + 30); await page.mouse.down(); await page.mouse.move(b.x + 100, b.y + 70, { steps: 5 }); await page.mouse.move(b.x + 200, b.y + 25, { steps: 5 }); await page.mouse.up(); };
await step("UXT-012 a guest fills the book from the QR with a password", async () => {
  // The guest scans with their own phone: drop the staff toast left by the step above, or it lands in the guest screenshots.
  await m.evaluate(() => { document.getElementById("toast").className = "toast hidden"; });
  await nav(m, "/tamu/k7m3q9"); await has(m, "Kata sandi buku tamu"); await shoot(m, "m-tamu-sandi", false);
  await m.getByLabel("Kata sandi buku tamu").fill("salah"); await m.getByRole("button", { name: "Lanjut" }).click(); await has(m, "Kata sandi salah. Tanyakan kepada petugas."); if (/Sisa percobaan/.test(await m.locator("main").innerText())) throw new Error("the remaining tries are disclosed");
  await m.getByLabel("Kata sandi buku tamu").fill("contoh123"); await m.getByRole("button", { name: "Lanjut" }).click(); await has(m, "Privasi"); if (/Pegawai Contoh|Pejabat Contoh/.test(await m.locator("main").innerText())) throw new Error("the guest form names staff"); await shoot(m, "m-tamu");
  await m.getByRole("button", { name: "Kirim" }).click(); await has(m, "Periksa 10 isian"); await has(m, "Ambil foto diri Anda. Foto wajib");
  await m.getByLabel("Nama tamu").fill("Tamu Contoh 10"); await m.getByLabel("Instansi atau asal").fill("Instansi Contoh H"); await m.getByLabel("Nomor HP atau WA").fill("+62 899 0000 0010");
  await m.getByLabel("Jenis keperluan").selectOption("Antar surat atau barang"); await m.getByLabel("Keperluan atau kegiatan").fill("Mengantar surat"); await m.getByLabel("Pejabat atau pegawai yang dituju").fill("Belum tahu");
  await m.getByLabel("Jenis identitas yang diperlihatkan").selectOption("Tidak ada"); await pad(m); await m.getByLabel("Saya setuju data saya dicatat").check();
  // A guest who cannot or will not give camera access cannot submit; they are sent to the front desk.
  await m.getByRole("button", { name: "Kamera tidak dapat dipakai (simulasi)" }).click(); await has(m, "Silakan menemui petugas."); await shoot(m, "m-tamu-foto-ditolak");
  await m.getByRole("button", { name: "Kirim" }).click(); if ((await m.locator("main").innerText()).includes("Terima kasih")) throw new Error("the form was accepted without a photo");
  await m.getByRole("button", { name: "Ambil foto", exact: true }).click(); await has(m, "Ambil ulang foto");
  await m.getByRole("button", { name: "Kirim" }).click(); await has(m, "Terima kasih, Tamu Contoh 10."); await has(m, "Nomor kunjungan 5"); await shoot(m, "m-tamu-terima");
  await m.getByRole("button", { name: "Saya sudah pulang" }).click(); await has(m, "Waktu pulang tercatat");
  await nav(m, "/tamu/b4x8t2"); await has(m, "Nama tamu"); if ((await m.locator("main").innerText()).includes("Kata sandi buku tamu")) throw new Error("the BA point asks for a password");
  await nav(m, "/tamu/p6z1w5"); await has(m, "Pengisian mandiri sedang ditutup. Silakan menemui petugas."); await nav(m, "/tamu/salah"); await has(m, "tidak dikenal");
  const t = await m.locator("#app").innerText(); if (/Pegawai Contoh|Pejabat Contoh/.test(t)) throw new Error("the closed page names a person");
});
await step("a guest is locked out after five wrong passwords (a simulation value)", async () => {
  await nav(m, "/tamu/k7m3q9");
  for (let i = 0; i < 5; i++) { await m.getByLabel("Kata sandi buku tamu").fill(`salah${i}`); await m.getByRole("button", { name: "Lanjut" }).click(); await m.waitForTimeout(40); }
  await has(m, "Terlalu banyak percobaan. Coba lagi nanti atau temui petugas."); await has(m, "nilai simulasi");
});
await step("P7 turns the password off and the guest page skips the step", async () => {
  await nav(m, "/beranda"); await as(m, "P7"); await nav(m, "/titik-tamu/TT1"); await has(m, "Kata sandi diatur pada");
  if ((await m.locator("#app").innerHTML()).includes("contoh123") || (await m.locator("#newPassword").inputValue()) !== "") throw new Error("the password is shown back");
  await m.locator("#passwordOn").uncheck(); await m.getByRole("button", { name: "Simpan pengaturan" }).click(); await has(m, "Pengaturan titik tersimpan");
  await nav(m, "/tamu/k7m3q9"); await has(m, "Nama tamu"); if ((await m.locator("main").innerText()).includes("Kata sandi buku tamu")) throw new Error("the password step is still there");
  await nav(m, "/beranda"); await as(m, "P7"); await nav(m, "/titik-tamu/TT1"); await m.locator("#passwordOn").check(); await m.getByRole("button", { name: "Simpan pengaturan" }).click(); await has(m, "Periksa 1 isian"); await has(m, "Atur kata sandi");
});
await step("P7 replaces a QR and the old one stops working", async () => {
  await nav(m, "/titik-tamu/TT2"); await has(m, "Kode QR"); await has(m, "https://ssk.dinkes.top/tamu/b4x8t2");
  if ((await m.locator("main svg[role=img][aria-label^='Kode QR menuju buku tamu']").count()) !== 1) throw new Error("the point has no scannable QR image");
  const before = await m.locator("main svg[role=img]").innerHTML();
  await m.getByRole("button", { name: "Ganti QR" }).click(); await m.locator("dialog").getByRole("button", { name: "Ganti QR" }).click(); await m.locator("dialog #reason").fill("Poster hilang dari ruang tamu."); await m.locator("dialog").getByRole("button", { name: "Ganti QR" }).click(); await has(m, "Versi QR 2");
  if ((await m.locator("main svg[role=img]").innerHTML()) === before) throw new Error("the QR image did not change after replacing the QR");
  if ((await m.locator("main").innerText()).includes("b4x8t2")) throw new Error("the old token is still shown"); await nav(m, "/tamu/b4x8t2"); await has(m, "tidak dikenal");
  await nav(m, "/titik-tamu/TT2/poster"); await has(m, "Pindai kode ini untuk mengisi buku tamu");
  if ((await m.locator(".poster svg[role=img]").count()) !== 1) throw new Error("the poster has no scannable QR image");
});

// every screen, every persona that can see it: axe in both themes, overflow at 360 px, one h1
const screens = [["P1", ["beranda", "agenda", "agenda/A1", "agenda-baru", "st", "st/ST-7K3QF", "st/ST-9QWEH", "st/ST-9QWEH/ubah", "dokumen"]], ["J1", ["beranda", "persetujuan", "persetujuan/ST-2M9XA", "pejabat"]], ["P6", ["dokumen/ST-4BTZN", "dokumen/ST-6VJKM", "srikandi", "srikandi/issue-ST-2HNVE", "buku-nomor", "cetak/ST-6VJKM/ST-6VJKM-st-all", "cetak/ST-8CWMU/ST-8CWMU-spd-P10", "templat"]], ["P7", ["alur", "pejabat-baru", "pejabat", "mitra", "mitra-baru", "jalur", "buku-tamu", "titik-tamu", "titik-tamu/TT1", "titik-tamu/TT3", "titik-tamu/baru", "titik-tamu/TT1/poster"]], ["J8", ["tandatangan", "tandatangan/ST-8CWMU", "cetak/ST-8CWMU/ST-8CWMU-st-all", "verifikasi/tidak-ada"]], ["P10", ["st/ST-5XPRA", "agenda/A7"]], ["J9", ["agenda/A8", "bagikan/A10"]], ["M5", ["jadwal", "jadwal/A7", "jadwal/A9", "rekap", "st"]], ["M2", ["rekap"]], ["M8", ["jadwal"]], ["P8", ["st", "tidak-ada", "buku-tamu", "buku-tamu/V1", "rekap-tamu", "titik-tamu", "titik-tamu/TT1"]], ["T1", ["beranda", "buku-tamu", "buku-tamu-baru", "buku-tamu/V1", "buku-tamu/V3", "buku-tamu/V4", "buku-tamu/V6", "buku-tamu/V1/koreksi", "rekap-tamu", "rekap-tamu/cetak"]], ["T2", ["buku-tamu", "buku-tamu-baru", "buku-tamu/V7"]], ["J4", ["beranda", "buku-tamu", "buku-tamu/V1", "rekap-tamu/cetak"]], ["tamu", ["tamu/k7m3q9", "tamu/b4x8t2", "tamu/p6z1w5", "tamu/salah"]]];
let scans = 0;
for (const [width, theme] of [[1280, "light"], [360, "light"], [1280, "dark"], [360, "dark"]]) {
  const q = await open(width); if (theme === "dark") await q.locator("[data-do=theme]").click();
  for (const [who, list] of screens) { if (who !== "tamu") await as(q, who); for (const s of list) {
    await nav(q, "/" + s);
    for (const wstep of s.endsWith("/ubah") ? [1, 2, 3, 4, 5] : [0]) {
      if (wstep) await q.locator(`[data-do=goto-step][data-id="${wstep}"]`).click();
      const over = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 0) problems.push(`overflow ${over}px ${width} ${s} ${wstep}`);
      const h1 = await q.locator("main h1").count(); if (h1 !== 1) problems.push(`${h1} h1 on ${s}`);
      const r = await new AxeBuilder({ page: q }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze(); scans++;
      for (const v of r.violations) problems.push(`axe ${v.id} ${theme} ${width} ${s} ${wstep}: ${v.nodes[0].target} ${(v.nodes[0].any[0]?.message ?? "").slice(0, 140)}`);
    } } }
  if (width === 360) { await as(q, "P1"); await nav(q, "/beranda"); await shoot(q, `m-home-${theme}`); await nav(q, "/agenda"); await q.getByRole("button", { name: "Kalender" }).click(); await shoot(q, `m-cal-${theme}`); await q.locator("[data-do=menu][aria-expanded]").click(); await shoot(q, `m-menu-${theme}`, false); }
  else { await as(q, "P1"); await nav(q, "/beranda"); await shoot(q, `home-${theme}`); await nav(q, "/agenda"); await q.getByRole("button", { name: "Kalender" }).click(); await shoot(q, `cal-${theme}`); await nav(q, "/st/ST-7K3QF"); await shoot(q, `detail-${theme}`); }
}
await browser.close();
console.log(`axe scans: ${scans}`);
console.log([...new Set(problems)].join("\n") || "No problems.");
process.exit(problems.length ? 1 : 0);
