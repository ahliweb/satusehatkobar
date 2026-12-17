# Status produk

## Metadata

- Version: `v0.2.16`
- Last updated: `2026-12-18`
- Changeset: `Layar alur persetujuan dan templat naskah disambungkan ke server dengan izin sebenarnya, dan diuji dari layar sampai basis data untuk TST-029 dan TST-032 (S1/07). Sebelumnya: Server alur persetujuan dan templat naskah (S1/06): tiga tabel, enam izin, enam operasi, aturan versi (terbit sekali, diterbitkan orang lain, tidak pernah diubah) dengan pagar di API dan basis data. Sebelumnya: Dua layar baru dibangun terhadap mock kontrak (S1/05): UI-11 Alur persetujuan dan UI-12 Templat naskah; kontrak mendapat draftedByMe, effectiveFrom templat, daftar tertutup placeholder, dan galat tanggal terbit; server dan izin baru menyusul (S1/06); belum digabung ke main. Sebelumnya: Layar Unit dan pejabat terhubung ke server data induk (S1/04): izin ssk.units.read menggantikan izin sementara, pemilih kantor dan akun menggantikan kolom UUID, step-up lewat dialog kode autentikator, kode galat server tampil, bukti ujung-ke-ujung terhadap PostgreSQL nyata; belum digabung ke main. Sebelumnya: Server data induk (S1/03): unit, pejabat, wilayah kerja, dua pemilih, enam izin baru, tiga migrasi 9003 sampai 9005; belum digabung ke main dan belum dipakai layar. Sebelumnya: Layar Unit dan pejabat (S1/02) ada di /admin/ssk-units, dibangun terhadap mock kontrak, belum terhubung ke server. Sebelumnya: Modul ssk: kerangka S1/01 ada (tabel, izin, otorisasi dua lapis, tiga rute baca; belum ada penulisan atau layar). Sebelumnya: ADR-SSK-0014: kode S1 dimulai sebelum Gerbang 9 dan produksi dibuka setelah S1 serta latihan pemulihan cadangan, tanpa menunggu Gerbang 15; kedua gerbang tetap belum lolos. Sebelumnya: Keputusan pemilik 2026-12-17 (ketiga): OD-18 dan OD-19; OD-13 posisi kerja; OD-17 dan OD-20 sikap sementara. Riset sumber publik untuk #149, #154, #155, #157; surat siap dikirim pemilik. Sebelumnya (kedua): OD-07 (tanpa jalur mendesak, terlambat sesudah 2 hari kerja) dan OD-12 (sasaran kualitas dan kekritisan important); tangkapan layar prototipe diekspor ulang. Sebelumnya: OD-11 (MFA pejabat dan admin lembaga), OD-21, OD-23 bagian foto (foto tamu wajib; spesifikasi, DPIA-003, THR-028, dan prototipe diperbarui), OD-24. Sebelumnya: IP klien selesai di staging: Traefik memercayai Cloudflare dan TRUSTED_PROXY_HOP_COUNT=2. Sebelumnya: modul template dinonaktifkan di tenant staging; IP klien di belakang Cloudflare diukur dan menjadi penghalang produksi sampai Traefik memercayai Cloudflare. Sebelumnya: staging berjalan (platform dasar, tenant sintetis); DNS kedua domain dibuat. Sebelumnya: Domain produksi dan staging ditetapkan; DNS dan deploy belum ada. Sebelumnya: spesifikasi dan prototipe buku tamu (slice T1); status organisasi menurut OD-02, OD-04, OD-15, dan OD-16 (#152).`

Halaman ini mencatat keadaan nyata, bukan rencana. Keadaan fondasi yang diwarisi ada di [docs/status.md](../status.md).

| Bagian                                                                                    | Keadaan                                                                                                                                                                                                                                                               | Bukti                                                  |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Fondasi AWCMS (admin, tenant, identitas, audit)                                           | Ada dan berjalan di lokal                                                                                                                                                                                                                                             | 440 migrasi terpasang di PostgreSQL 18.7 kosong        |
| Situs publik profil `landing`                                                             | Ada, isi netral                                                                                                                                                                                                                                                       | `bun run check` tanpa galat                            |
| Spesifikasi slice S1, termasuk hierarki puskesmas, rumah sakit, farmasi, dan laboratorium | Draf lengkap. Kode fitur dimulai atas pengecualian pemilik ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)); Gerbang 9 belum lolos                                                                                                                     | `bun run ssk:spec:check`                               |
| Spesifikasi slice E1, akses mitra dari pusat sampai RT                                    | Draf lengkap                                                                                                                                                                                                                                                          | `bun run ssk:spec:check`                               |
| Spesifikasi slice E2, TTE BSrE dan SRIKANDI                                               | Draf lengkap                                                                                                                                                                                                                                                          | [integrasi.md](integrasi.md)                           |
| Sambungan ke BSrE dan SRIKANDI                                                            | **Belum ada**; baru simulasi                                                                                                                                                                                                                                          | `bun run ssk:mock:esign`                               |
| Rancangan sistem                                                                          | Draf, diperiksa terhadap kode platform                                                                                                                                                                                                                                | [system-design.md](system-design.md)                   |
| Bentuk cetak ST dan SPD menurut Perbup 7/2025                                             | Ada di prototipe; belum diperiksa operator surat                                                                                                                                                                                                                      | [naskah-cetak.md](naskah-cetak.md)                     |
| Spesifikasi slice T1, buku tamu dengan QR dan kata sandi titik                            | Draf lengkap. Foto tamu wajib (OD-23, 17 Desember 2026); OD-21 dan OD-24 diputuskan; OD-22 dan angka OD-23 masih terbuka                                                                                                                                              | [buku-tamu.md](buku-tamu.md), `bun run ssk:spec:check` |
| Kontrak API dan mock                                                                      | Draf                                                                                                                                                                                                                                                                  | `bun run ssk:mock`                                     |
| Prototipe dapat diklik                                                                    | Ada, belum diuji pengguna                                                                                                                                                                                                                                             | `design/prototype/index.html`                          |
| Uji usabilitas dengan pegawai                                                             | **Belum dilakukan**                                                                                                                                                                                                                                                   | [ux.md](ux.md) §5                                      |
| Gerbang 9, S1, E1, E2, dan T1                                                             | **Belum lolos**                                                                                                                                                                                                                                                       | [gerbang-9.md](gerbang-9.md)                           |
| Modul template yang tidak dipakai SSK, per tenant                                         | Prosedur dan daftar 41 modul ada. **Diterapkan di tenant staging** 17 Desember 2026: 23 nonaktif, 18 aktif. Modul nonaktif dijawab 403, bukan 404. Produksi belum ada                                                                                                 | [modul-tenant.md](modul-tenant.md) §10                 |
| Modul `ssk` (tabel, API, layar)                                                           | **Kerangka, server data induk, server alur persetujuan dan templat, dan tiga layar ada** (S1/01 sampai S1/07, belum digabung ke main): 14 tabel dengan RLS, dua belas izin yang ditegakkan (`ssk.duty_orders.read`, `ssk.units.read                                   | manage`, `ssk.office_holders.read                      | assign | revoke`, `ssk.approval_policies.read | configure | publish`, dan `ssk.document_templates.read | configure | publish`; 50 izin lain disemai slice berikutnya), otorisasi dua lapis (baca dan tulis), tiga rute baca surat tugas, sepuluh operasi data induk, dan enam operasi versi: unit (daftar, buat, ubah), pejabat (daftar, tetapkan, akhiri; dua yang terakhir lewat step-up), wilayah kerja (baca, ganti), dan dua pemilih (kantor, akun); lalu alur persetujuan (daftar, susun draf, terbitkan) dan templat naskah (daftar, susun draf, terbitkan), yang diterbitkan oleh administrator lain lewat step-up dan tidak pernah diubah sesudahnya. Penulisan ST dan agenda serta layar lain **belum ada**. Tiga layar ada, semuanya terhubung ke server. Yang pertama: `/admin/ssk-units`(UI-10, S1/02 dan S1/04, belum digabung ke main), yang membaca dan menulis lewat server dengan izin`ssk.units.read`(bagian pejabat butuh`ssk.office_holders.read`; tombol tulis butuh izin tulisnya), dan diuji terhadap PostgreSQL nyata untuk TST-030, TST-031, TST-038, dan TST-039. Dua lainnya: `/admin/ssk-approval-policies`(UI-11) dan`/admin/ssk-document-templates`(UI-12), S1/05, S1/05 dan S1/07: dibangun terhadap mock kontrak, lalu disambungkan ke server dengan izin masuk`ssk.approval_policies.read`dan`ssk.document_templates.read`; diuji di browser terhadap mock dan terhadap PostgreSQL nyata untuk TST-029 dan TST-032 | README modul `apps/cms/src/modules/ssk/`, [system-design.md](system-design.md) §3 |
| Staging                                                                                   | **Berjalan** sejak 17 Desember 2026 di `https://ssk-staging.dinkes.top`: platform dasar template dengan satu tenant sintetis; fitur SSK belum ada kodenya                                                                                                             | [penerapan.md](penerapan.md)                           |
| Produksi                                                                                  | **Belum dipasang**; menunggu S1 selesai dan latihan pemulihan cadangan luar-host berhasil ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)); Gerbang 15 tetap belum lolos                                                                               | [penerapan.md](penerapan.md)                           |
| IP klien untuk batas laju dan log                                                         | Selesai di staging 17 Desember 2026: Traefik bersama memercayai Cloudflare, ukur ulang menunjukkan entri kedua dari kanan selalu IP klien, dan staging memakai `TRUSTED_PROXY_HOP_COUNT=2`. Uji login dari dua jaringan belum. Produksi: ukur ulang di stack produksi | [penerapan.md](penerapan.md) §11                       |
| Domain produk                                                                             | Ditetapkan pemilik 17 Desember 2026: `ssk.dinkes.top` (produksi), `ssk-staging.dinkes.top` (staging). Catatan DNS keduanya ada sejak 17 Desember 2026 (di-proxy Cloudflare); hanya staging yang sudah dipasang                                                        | [system-design.md](system-design.md) §8                |

## Yang tidak boleh diasumsikan

- Dari tabel `awcms_ssk_*`, izin `ssk.*`, dan rute `/api/v1/ssk`, yang ada di kode adalah kerangka S1/01 (sepuluh tabel, tiga rute baca surat tugas), server data induk S1/03 (satu tabel wilayah kerja, sepuluh rute unit, pejabat, wilayah kerja, dan pemilih), server versi S1/06 (tiga tabel: versi alur, langkahnya, dan versi templat; enam rute daftar, susun draf, dan terbitkan), dan layar `/admin/ssk-units` (S1/02 dan S1/04) yang terhubung ke server. Dua layar lain (`/admin/ssk-approval-policies` dan `/admin/ssk-document-templates`, S1/05) ada dan, sejak S1/07, terhubung ke server S1/06. Selebihnya hanya ada di dokumen.
- Modul lain dari template (commerce, booking, news, dan seterusnya) ikut terbawa, tetapi bukan bagian SSK. Daftar dan cara menonaktifkannya per tenant ada di [modul-tenant.md](modul-tenant.md); keputusan tentang modul situs publik masih di pemilik.
- Alur dinas, puskesmas, dan rumah sakit sudah diputuskan pemilik (OD-02); struktur dan alur instalasi farmasi dan laboratorium masih usulan sampai naskah pembentukannya ada (#154). Kolom Status di [katalog organisasi](katalog/organisasi.md) membedakan terverifikasi, diputuskan, dan usulan.
- Data RW dan RT belum ada. Data wilayah nasional berhenti di desa dan kelurahan.
- Belum ada penilaian hukum. Kolom dasar hukum di [dpia.md](dpia.md) adalah usulan untuk diperiksa.

## Changelog

### 2026-12-18 - v0.2.16

- Layar Alur persetujuan (UI-11) dan Templat naskah (UI-12) disambungkan ke server S1/06 (S1/07, isu #184). Izin masuk layar menjadi `ssk.approval_policies.read` dan `ssk.document_templates.read`, menggantikan izin pengganti `ssk.duty_orders.read`; tombol susun hanya dengan `configure`, tombol terbitkan hanya dengan `publish`; menu samping memakai izin baca masing-masing. Keenam izin dikeluarkan dari `NOT_YET_SCREENED` dan `ssk.duty_orders.read` masuk kembali ke sana karena tidak ada layar yang memakainya. Layar dan kontrak tidak berubah (ukuran aset aplikasi sama: 628.454 B, anggaran 628.600 B tidak dinaikkan). Bukti: spesifikasi Playwright `admin-ssk-approval-templates.e2e.ts` (5 uji: TST-029-1, TST-029-2, TST-032-1, TST-032-2, dan penolakan akses) lolos terhadap PostgreSQL 18.7 sekali pakai dan aplikasi hasil build lokal, bersama `admin-ssk-units.e2e.ts` (17 uji bersama, dua kali berturut-turut); suite mock 63 uji tetap lolos. Penyiapan e2e bersama diberi keacakan agar dua spesifikasi yang menyiapkan dunia pada milidetik yang sama tidak bertabrakan pada kode kantor, kode desa, dan nomor pegawai. Catatan: surat yang "tetap memakai versi 1" pada TST-032-1 adalah ST dan ronde yang ditulis langsung ke basis data, karena layar pengajuan ST belum ada; aplikasi terhubung sebagai superuser di sana, sehingga RLS dibuktikan oleh uji integrasi. Pemilik yang sudah punya tenant perlu menjalankan `bun run identity-access:permissions:backfill` setelah migrasi agar enam izin baru sampai ke peran. Belum ada leg `local-ci/*` yang menjalankan e2e admin `apps/cms` maupun suite `apps/cms/tests/ssk-mock/`.

### 2026-12-18 - v0.2.15

- Server alur persetujuan dan templat naskah (S1/06, isu #183): `GET|POST /api/v1/ssk/approval-policies`, `POST .../{policyId}/publish`, `GET|POST /api/v1/ssk/document-templates`, `POST .../{templateId}/publish`; tiga tabel (`sql/9007`), dua belas izin (enam baru, `sql/9006`), dan pagar basis data (`sql/9008`). Versi baru bernomor tertinggi ditambah satu; menerbitkan butuh step-up dan administrator selain penyusun (SOD-05 dan SOD-06, ditegakkan API dan pemicu); versi terbit dan langkahnya tidak dapat diubah; versi di bawah yang sudah terbit dan tanggal sebelum versi sebelumnya ditolak; kunci asing `policy_id` ronde dan `template_id` dokumen ditambahkan. Teruji terhadap PostgreSQL nyata untuk TST-029 dan TST-032. Layar belum disambungkan (S1/07). Tidak ada nilai yang belum diputuskan pemilik yang dikunci: komposisi alur (OD-02), sebutan penanda tangan SPD (OD-04), dan lama tunggu (OD-07) tetap data. Usulan yang belum diputuskan pemilik: daftar tertutup 14 placeholder, templat berlaku untuk seluruh tenant walau izinnya per lembaga, dan peran `commitment_officer` belum dapat disimpan sebagai langkah.

### 2026-12-18 - v0.2.14

- Layar Alur persetujuan (UI-11) dan Templat naskah (UI-12) dibangun terhadap mock kontrak (S1/05, isu #182): `/admin/ssk-approval-policies` dan `/admin/ssk-document-templates`. Keduanya menampilkan versi dengan posisi pada hari ini (draf, berlaku, berlaku nanti, tergantikan, dihentikan), tidak punya kontrol ubah untuk versi terbit (hanya "Susun versi baru dari ini"), menerbitkan lewat dialog tanggal berlaku dan step-up, dan memberi tahu pembuat draf mengapa ia tidak dapat menerbitkan (SOD-05 dan SOD-06). Templat disusun dari blok terstruktur dan daftar tertutup nilai; teks dengan tanda kurung sudut ditolak (THR-013). Menu dan masuk layar memakai izin pengganti `ssk.duty_orders.read` sampai S1/07; izin sebenarnya disemai S1/06. Kontrak: `Policy` dan `Template` mendapat `draftedByMe`, `Template` mendapat `effectiveFrom`, `placeholder` menjadi daftar tertutup 14 nilai, dan kedua operasi terbit memuat galat `VALIDATION_ERROR` untuk `effectiveFrom`. Spesifikasi data: `published_at` pada kebijakan dan templat, `effective_from` pada templat. Bukti: suite mock 63 uji (30 baru, termasuk TST-029-1/2 dan TST-032-1/2 sisi layar, axe tanpa pelanggaran serious atau critical, dan tanpa gulir mendatar pada 360 px) dan 28 uji unit. Yang baru terbukti sisi layar; aturan di server (versi tidak boleh diubah, penerbit berbeda dari penyusun, versi berjalan tetap) dibuktikan di S1/06 dan S1/07. Anggaran aset klien naik menjadi 628.600 B. Daftar tertutup 14 nilai pengisi (placeholder) adalah usulan, bukan keputusan pemilik.

### 2026-12-18 - v0.2.13

- Layar Unit dan pejabat dipindah dari mock ke server (S1/04, isu #181). Izin masuk layar `ssk.units.read` menggantikan `ssk.duty_orders.read`; bagian pejabat hanya dengan `ssk.office_holders.read`; kontrol tulis hanya dengan izin tulisnya (tetapkan pejabat juga butuh `ssk.units.manage`, karena pemilih akun memakainya). Kolom UUID kantor dan akun diganti pemilih (`sskOfficeSearch`, `sskAccountSearch`, minimal 2 huruf untuk akun). Tetapkan dan akhiri pejabat yang dijawab `STEP_UP_REQUIRED` membuka dialog kode autentikator, memanggil `POST /api/v1/auth/mfa/step-up`, lalu mengulang dengan Idempotency-Key yang sama. Kode galat server ditampilkan dengan kata-kata: `STATE_CONFLICT`, galat kolom `VALIDATION_ERROR`, `ACCESS_DENIED`, dan `OUTSIDE_PARENT_AREA` dengan `details`. Kelima izin dikeluarkan dari `NOT_YET_SCREENED`. Kontrak: contoh `OUTSIDE_PARENT_AREA` memuat `details`. Bukti: suite mock 33 uji; spesifikasi Playwright `admin-ssk-units.e2e.ts` (12 uji, lolos terhadap PostgreSQL 18.7 sekali pakai dan aplikasi lokal). Catatan: uji ujung-ke-ujung tidak mendaftarkan autentikator sungguhan, sehingga kode yang diterima hanya diuji terhadap stand-in di suite mock; aplikasi terhubung sebagai superuser di sana, jadi RLS dibuktikan oleh uji integrasi, bukan oleh uji ini. Belum ada leg `local-ci/*` yang menjalankan e2e admin `apps/cms` maupun suite `apps/cms/tests/ssk-mock/`.

### 2026-12-18 - v0.2.12

- Server data induk (S1/03, isu #180): unit dengan hierarki yang diperiksa API dan pemicu basis data, register pejabat dengan constraint tanpa tumpang tindih pada masa definitif, wilayah kerja per unit, dan dua pemilih. Enam izin disemai (`ssk.units.read|manage`, `ssk.office_holders.read|assign|revoke`); tetapkan dan akhiri pejabat memakai step-up platform. Kontrak: `effectiveTo` eksklusif, cara menyelesaikan step-up, dua operasi pemilih baru (`sskOfficeSearch`, `sskAccountSearch`), kolom `row_version` dan `service_area_version` pada unit. Diuji terhadap PostgreSQL nyata (peran runtime dengan RLS). Layar belum dipindah dari mock ke server (S1/04); setelah migrasi, tenant yang sudah ada perlu `bun run identity-access:permissions:backfill`.

### 2026-12-18 - v0.2.11

- Layar Unit dan pejabat (UI-10, S1/02): unit dan hierarki, register pejabat bertanggal, wilayah kerja unit. Diuji di peramban terhadap mock kontrak (`apps/cms/tests/ssk-mock/`), bukan terhadap server. Izin `ssk.units.*` dan `ssk.office_holders.*` belum disemai; masuk ke layar memakai `ssk.duty_orders.read` sementara.

### 2026-12-18 - v0.2.10

- Modul `ssk` S1/01: sepuluh tabel, izin baca ST, otorisasi dua lapis (API dan RLS), tiga rute baca. Belum ada penulisan atau layar.

### 2026-12-17 - v0.2.9

- Pengecualian pemilik ADR-SSK-0014: kode fitur S1 dimulai; Gerbang 9 dan Gerbang 15 tetap belum lolos; isu non-teknis tetap terbuka dengan label `status:blocked`.

### 2026-12-17 - v0.2.8

- OD-18 dan OD-19 diputuskan; OD-13 sebagai posisi kerja; OD-17 dan OD-20 sebagai sikap sementara.
- Riset sumber publik: Perbup 12/2025 dibaca lengkap; Perbup 9/2020 tidak memuat jadwal retensi; naskah UPTD laboratorium ditemukan, instalasi farmasi belum; tidak ada daftar desa per puskesmas di sumber publik; petunjuk publik SRIKANDI dan TTE. Isu #149, #154, #155, dan #157 tetap menunggu jawaban instansi.

### 2026-12-17 - v0.2.7

- OD-07 dan OD-12 diputuskan pemilik; keduanya butir Gerbang 15. Angka OD-23 tetap ditetapkan sesudah pilot. Tangkapan layar prototipe diekspor ulang dengan langkah foto tamu.

### 2026-12-17 - v0.2.6

- OD-11, OD-21, OD-23 (bagian foto), dan OD-24 diputuskan pemilik. Foto tamu wajib: REQ-074 sampai REQ-076, `awcms_ssk_guest_photos`, `ssk.guest_photos.read`, THR-028, DPIA-003, dan prototipe.

### 2026-12-17 - v0.2.5

- IP klien selesai di staging: Traefik memercayai Cloudflare, `TRUSTED_PROXY_HOP_COUNT=2`; bukan lagi penghalang produksi selain ukur ulang di stack produksi.

### 2026-12-17 - v0.2.4

- Modul template dinonaktifkan di tenant staging (23 nonaktif, 18 aktif).
- IP klien di belakang Cloudflare dan Traefik diukur; perbaikan diputuskan pemilik dan belum selesai.

### 2026-12-17 - v0.2.3

- Staging berjalan (platform dasar, tenant sintetis); DNS kedua domain dibuat; produksi belum dipasang.

### 2026-12-17 - v0.2.2

- Domain produk ditetapkan pemilik (`ssk.dinkes.top`, `ssk-staging.dinkes.top`) dan DNS keduanya ada; produksi belum dipasang.

### 2026-12-17 - v0.2.1

- Menggabungkan perubahan `main` dari #165: alur dinas, puskesmas, dan rumah sakit sudah diputuskan; hanya UPTD yang masih usulan (#152).

### 2026-12-15 - v0.2.0

- Baris spesifikasi slice T1 buku tamu.

### 2026-12-15 - v0.1.1

- Menambah baris penonaktifan modul template per tenant dan menautkan [modul-tenant.md](modul-tenant.md) (issue #151).

### 2026-12-15 - v0.1.0

- Versi awal.
