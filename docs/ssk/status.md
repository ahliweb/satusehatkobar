# Status produk

## Metadata

- Version: `v0.2.10`
- Last updated: `2026-12-18`
- Changeset: `Layar Unit dan pejabat (S1/02) ada di /admin/ssk-units, dibangun terhadap mock kontrak, belum terhubung ke server. Sebelumnya: Modul ssk: kerangka S1/01 ada (tabel, izin, otorisasi dua lapis, tiga rute baca; belum ada penulisan atau layar). Sebelumnya: Keputusan pemilik 2026-12-17 (ketiga): OD-18 dan OD-19; OD-13 posisi kerja; OD-17 dan OD-20 sikap sementara. Riset sumber publik untuk #149, #154, #155, #157; surat siap dikirim pemilik. Sebelumnya (kedua): OD-07 (tanpa jalur mendesak, terlambat sesudah 2 hari kerja) dan OD-12 (sasaran kualitas dan kekritisan important); tangkapan layar prototipe diekspor ulang. Sebelumnya: OD-11 (MFA pejabat dan admin lembaga), OD-21, OD-23 bagian foto (foto tamu wajib; spesifikasi, DPIA-003, THR-028, dan prototipe diperbarui), OD-24. Sebelumnya: IP klien selesai di staging: Traefik memercayai Cloudflare dan TRUSTED_PROXY_HOP_COUNT=2. Sebelumnya: modul template dinonaktifkan di tenant staging; IP klien di belakang Cloudflare diukur dan menjadi penghalang produksi sampai Traefik memercayai Cloudflare. Sebelumnya: staging berjalan (platform dasar, tenant sintetis); DNS kedua domain dibuat. Sebelumnya: Domain produksi dan staging ditetapkan; DNS dan deploy belum ada. Sebelumnya: spesifikasi dan prototipe buku tamu (slice T1); status organisasi menurut OD-02, OD-04, OD-15, dan OD-16 (#152).`

Halaman ini mencatat keadaan nyata, bukan rencana. Keadaan fondasi yang diwarisi ada di [docs/status.md](../status.md).

| Bagian                                                                                    | Keadaan                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Bukti                                                                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Fondasi AWCMS (admin, tenant, identitas, audit)                                           | Ada dan berjalan di lokal                                                                                                                                                                                                                                                                                                                                                                                                                                        | 440 migrasi terpasang di PostgreSQL 18.7 kosong                                   |
| Situs publik profil `landing`                                                             | Ada, isi netral                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `bun run check` tanpa galat                                                       |
| Spesifikasi slice S1, termasuk hierarki puskesmas, rumah sakit, farmasi, dan laboratorium | Draf lengkap                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `bun run ssk:spec:check`                                                          |
| Spesifikasi slice E1, akses mitra dari pusat sampai RT                                    | Draf lengkap                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `bun run ssk:spec:check`                                                          |
| Spesifikasi slice E2, TTE BSrE dan SRIKANDI                                               | Draf lengkap                                                                                                                                                                                                                                                                                                                                                                                                                                                     | [integrasi.md](integrasi.md)                                                      |
| Sambungan ke BSrE dan SRIKANDI                                                            | **Belum ada**; baru simulasi                                                                                                                                                                                                                                                                                                                                                                                                                                     | `bun run ssk:mock:esign`                                                          |
| Rancangan sistem                                                                          | Draf, diperiksa terhadap kode platform                                                                                                                                                                                                                                                                                                                                                                                                                           | [system-design.md](system-design.md)                                              |
| Bentuk cetak ST dan SPD menurut Perbup 7/2025                                             | Ada di prototipe; belum diperiksa operator surat                                                                                                                                                                                                                                                                                                                                                                                                                 | [naskah-cetak.md](naskah-cetak.md)                                                |
| Spesifikasi slice T1, buku tamu dengan QR dan kata sandi titik                            | Draf lengkap. Foto tamu wajib (OD-23, 17 Desember 2026); OD-21 dan OD-24 diputuskan; OD-22 dan angka OD-23 masih terbuka                                                                                                                                                                                                                                                                                                                                         | [buku-tamu.md](buku-tamu.md), `bun run ssk:spec:check`                            |
| Kontrak API dan mock                                                                      | Draf                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `bun run ssk:mock`                                                                |
| Prototipe dapat diklik                                                                    | Ada, belum diuji pengguna                                                                                                                                                                                                                                                                                                                                                                                                                                        | `design/prototype/index.html`                                                     |
| Uji usabilitas dengan pegawai                                                             | **Belum dilakukan**                                                                                                                                                                                                                                                                                                                                                                                                                                              | [ux.md](ux.md) §5                                                                 |
| Gerbang 9, S1, E1, E2, dan T1                                                             | **Belum lolos**                                                                                                                                                                                                                                                                                                                                                                                                                                                  | [gerbang-9.md](gerbang-9.md)                                                      |
| Modul template yang tidak dipakai SSK, per tenant                                         | Prosedur dan daftar 41 modul ada. **Diterapkan di tenant staging** 17 Desember 2026: 23 nonaktif, 18 aktif. Modul nonaktif dijawab 403, bukan 404. Produksi belum ada                                                                                                                                                                                                                                                                                            | [modul-tenant.md](modul-tenant.md) §10                                            |
| Modul `ssk` (tabel, API, layar)                                                           | **Kerangka ada** (S1/01, belum digabung ke main): 10 tabel dengan RLS, izin `ssk.duty_orders.read` (61 izin lain disemai slice berikutnya), otorisasi dua lapis, tiga rute baca. Penulisan, alur persetujuan, dan layar lain **belum ada**. Satu layar ada: `/admin/ssk-units` (unit, pejabat, wilayah kerja; S1/02, belum digabung ke main), yang bekerja terhadap mock kontrak dan belum membaca server; izinnya sementara `ssk.duty_orders.read` sampai S1/04 | README modul `apps/cms/src/modules/ssk/`, [system-design.md](system-design.md) §3 |
| Staging                                                                                   | **Berjalan** sejak 17 Desember 2026 di `https://ssk-staging.dinkes.top`: platform dasar template dengan satu tenant sintetis; fitur SSK belum ada kodenya                                                                                                                                                                                                                                                                                                        | [penerapan.md](penerapan.md)                                                      |
| Produksi                                                                                  | **Belum dipasang**; menunggu Gerbang 15 dan cadangan luar-host teruji                                                                                                                                                                                                                                                                                                                                                                                            | [penerapan.md](penerapan.md)                                                      |
| IP klien untuk batas laju dan log                                                         | Selesai di staging 17 Desember 2026: Traefik bersama memercayai Cloudflare, ukur ulang menunjukkan entri kedua dari kanan selalu IP klien, dan staging memakai `TRUSTED_PROXY_HOP_COUNT=2`. Uji login dari dua jaringan belum. Produksi: ukur ulang di stack produksi                                                                                                                                                                                            | [penerapan.md](penerapan.md) §11                                                  |
| Domain produk                                                                             | Ditetapkan pemilik 17 Desember 2026: `ssk.dinkes.top` (produksi), `ssk-staging.dinkes.top` (staging). Catatan DNS keduanya ada sejak 17 Desember 2026 (di-proxy Cloudflare); hanya staging yang sudah dipasang                                                                                                                                                                                                                                                   | [system-design.md](system-design.md) §8                                           |

## Yang tidak boleh diasumsikan

- Dari tabel `awcms_ssk_*`, izin `ssk.*`, dan rute `/api/v1/ssk`, yang ada di kode kerangka S1/01 (sepuluh tabel, tiga rute baca) dan layar `/admin/ssk-units` (S1/02) yang belum terhubung ke server. Selebihnya hanya ada di dokumen.
- Modul lain dari template (commerce, booking, news, dan seterusnya) ikut terbawa, tetapi bukan bagian SSK. Daftar dan cara menonaktifkannya per tenant ada di [modul-tenant.md](modul-tenant.md); keputusan tentang modul situs publik masih di pemilik.
- Alur dinas, puskesmas, dan rumah sakit sudah diputuskan pemilik (OD-02); struktur dan alur instalasi farmasi dan laboratorium masih usulan sampai naskah pembentukannya ada (#154). Kolom Status di [katalog organisasi](katalog/organisasi.md) membedakan terverifikasi, diputuskan, dan usulan.
- Data RW dan RT belum ada. Data wilayah nasional berhenti di desa dan kelurahan.
- Belum ada penilaian hukum. Kolom dasar hukum di [dpia.md](dpia.md) adalah usulan untuk diperiksa.

## Changelog

### 2026-12-18 - v0.2.10

- Layar Unit dan pejabat (UI-10, S1/02): unit dan hierarki, register pejabat bertanggal, wilayah kerja unit. Diuji di peramban terhadap mock kontrak (`apps/cms/tests/ssk-mock/`), bukan terhadap server. Izin `ssk.units.*` dan `ssk.office_holders.*` belum disemai; masuk ke layar memakai `ssk.duty_orders.read` sementara.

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
