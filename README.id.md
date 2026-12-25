🇮🇩 Bahasa Indonesia · 🇬🇧 [English (source)](README.md)

<!-- i18n-source-hash: sha256:443b361d57ee14a1deaa06073aabfe54ca6f78672b89b1dc3aedacd83447e176 -->

[![License](https://img.shields.io/badge/License-MIT-blue)](LICENSE) [![runtime](https://img.shields.io/badge/runtime-Bun-blue?logo=bun&logoColor=white)](https://bun.sh)

# Satu Sehat Kobar

Satu Sehat Kobar (SSK) adalah aplikasi kerja internal untuk dinas kesehatan kabupaten dan fasilitas kesehatannya. Pegawai merencanakan kegiatan, mengajukan Surat Tugas, menunggu persetujuan bertingkat, lalu menerima dokumen resmi bernomor. Slice berikutnya (E1) memungkinkan pemangku kepentingan di luar dinas, dari pusat sampai ketua RW dan RT, melihat jadwal yang dibagikan ke wilayahnya lewat akun bernama. Slice lain (E2) menambah tanda tangan elektronik tersertifikasi dan pencatatan di SRIKANDI, aplikasi kearsipan nasional.

SSK **tidak memuat data pasien** dan tidak menggantikan aplikasi kearsipan nasional.

## Keadaan sekarang

| Bagian | Keadaan |
| --- | --- |
| Fondasi AWCMS: admin, tenant, identitas, audit, situs publik | Berjalan di lokal |
| Spesifikasi slice S1 (agenda sampai surat terbit), E1 (akses wilayah), dan E2 (tanda tangan elektronik dan SRIKANDI) | Draf lengkap |
| Sambungan ke BSrE dan SRIKANDI | **Belum ada.** Baru simulasi lokal |
| Kontrak API dengan mock yang dihasilkan | Draf |
| Prototipe yang dapat diklik | Siap diuji; belum ada pengujian |
| Fitur SSK (modul `ssk`) | Slice S1 ada di kode dan belum tercatat terpasang di server. Pengerjaannya dimulai atas pengecualian pemilik ([ADR-SSK-0014](docs/ssk/adr/0014-pengecualian-gerbang-oleh-pemilik.md)); Gerbang 9 belum lolos |
| Staging | Berjalan sejak 17 Desember 2026 dengan satu tenant sintetis |
| Produksi | Belum ada |

Catatan terbarunya ada di [`docs/ssk/status.md`](docs/ssk/status.md).

## Mulai dari sini

| Anda | Baca |
| --- | --- |
| Pegawai dinas atau pengambil keputusan | [`docs/ssk/README.md`](docs/ssk/README.md) |
| Menguji prototipe | Buka `design/prototype/index.html` di peramban, lalu [`docs/ssk/ux.md`](docs/ssk/ux.md) |
| Kontributor atau agen AI | [`AGENTS.md`](AGENTS.id.md), lalu [`CONTRIBUTING.md`](CONTRIBUTING.id.md) |
| Mencari rujukan platform yang diwarisi | [`docs/README.md`](docs/README.id.md) |
| Melaporkan kerentanan | [`SECURITY.md`](SECURITY.id.md) |

## Menjalankan di lokal

Anda memerlukan Bun 1.4.5 dan Docker.

```bash
cp .env.example .env
cp apps/cms/.env.example apps/cms/.env
bun install --frozen-lockfile
bun run db:up
bun run db:migrate:cms
bun test
```

| Perintah | Kegunaan |
| --- | --- |
| `bun run ssk:spec` | Memeriksa spesifikasi dan menghasilkan ulang katalognya |
| `bun run ssk:spec:check` | Pemeriksaan yang sama, gagal bila katalog basi |
| `bun run ssk:mock` | Menyajikan contoh kontrak API di port 4323 |
| `bun run ssk:mock:esign` | Menyimulasikan layanan tanda tangan BSrE di port 4324 |
| `bun run ssk:prototype` | Membangun prototipe |
| `bun run ssk:prototype:check` | Menjalankan prototipe di peramban sungguhan, dengan axe |
| `bun run ssk:prototype:export` | Membuat gambar layar dan contoh cetak di samping prototipe |
| `bun run check:cms` | Rangkaian gerbang penuh `apps/cms` |
| `bun run ci` | Semua leg CI lokal produk ini |

## Susunan

```
apps/cms/          ahliweb/awcms, disematkan utuh dengan git subtree: admin, API, database
apps/storefront/   situs publik, dibangun dengan SITE_PROFILE=landing
docs/ssk/          dokumen produk, spesifikasi, dan kontrak API
design/prototype/  prototipe yang dapat diklik; bukan kode produk
tools/ssk/         pemeriksa spesifikasi, server mock, pembangun prototipe
packages/, tools/  gerbang, kontrak bersama, dan perkakas rilis, diwarisi
```

Repo ini dimulai dari template [`ahliweb/awcms-one`](https://github.com/ahliweb/awcms-one) beserta riwayatnya, supaya perbaikan tetap dapat diambil. Modul yang tidak dipakai SSK, misalnya commerce, ikut terbawa. Modul itu bukan bagian produk ini, dan penonaktifannya untuk tenant SSK ada di [backlog](docs/ssk/backlog.md). Pohon AWCMS-Micro sebelumnya dipensiunkan; [`docs/ssk/asal-konsep.md`](docs/ssk/asal-konsep.md) mencatat apa yang dipertahankan dari konsepnya.

## Lisensi

[MIT](LICENSE).
