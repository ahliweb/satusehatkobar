# Gerbang 9: kesiapan sebelum kode

## Metadata

- Version: `v0.2.0`
- Last updated: `2026-12-17`
- Changeset: `Pengecualian pemilik (ADR-SSK-0014): kode S1 dimulai; gerbang tetap belum lolos, butir non-teknis pindah ke Gerbang 15. Sebelumnya: Slice E1 dan E2: OD-18 dan OD-19 diputuskan; OD-13 posisi kerja; OD-17 dan OD-20 sikap sementara menunggu pihak luar. Sebelumnya: Semua OD yang menahan Gerbang 9 slice S1 sudah diputuskan; gerbang tetap belum lolos.`

**Hasil 15 Desember 2026: belum lolos.** Halaman ini persiapan, bukan berita acara. Berita acara dibuat orang yang berwenang setelah semua butir terbukti.

**Pengecualian pemilik, 17 Desember 2026 ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)):** kode fitur slice S1 dimulai walaupun gerbang ini belum lolos. Gerbang ini **tetap belum lolos**. Butir di bagian 2 yang memerlukan orang pindah menjadi syarat Gerbang 15 dan dikerjakan sambil SSK dipakai. Slice T1, E1, dan E2 tetap menunggu gerbangnya sendiri.

## 1. Butir yang dapat diperiksa dengan perintah

Jalankan `bun run ssk:spec:check`.

| Butir | Hasil |
| --- | --- |
| Setiap kebutuhan punya layar, tabel, izin, operasi, dan sedikitnya dua skenario uji | Lolos |
| Setiap layar, tabel, izin, operasi, ancaman, dan aturan melayani kebutuhan | Lolos |
| Setiap operasi punya izin yang terdaftar | Lolos |
| Setiap tabel punya kelas data dan retensi | Lolos, nilainya usulan (OD-09) |
| Setiap contoh kontrak sesuai skemanya | Lolos |
| Mock dihasilkan dari kontrak | Lolos |
| Setiap peristiwa punya produsen, konsumen, dan versi skema | Lolos |
| Setiap jenis unit punya induk yang sah dan setiap tingkat berakhir pada pejabat akhir | Lolos, sebagian barisnya usulan |
| Izin mitra hanya ada di rute mitra | Lolos |
| Hanya satu operasi terbuka tanpa akun, dan hanya baca | Lolos |
| Salinan kontrak BSrE sesuai contohnya dan tanpa NIK | Lolos; belum dicocokkan dengan layanan aslinya |

Rancangan sistem menemukan sebelas celah platform ([system-design.md](system-design.md) §10). Masing-masing punya issue, tetapi ADR-SSK-0002 sampai 0013 masih menunggu persetujuan pemilik.

## 2. Butir yang memerlukan orang

| Butir | Keadaan | Yang dibutuhkan |
| --- | --- | --- |
| Uji usabilitas dengan pegawai | **Belum** | Pemilik menunjuk moderator dan peserta |
| Keputusan OD-01 sampai OD-06, OD-08, OD-10, OD-14, OD-15, OD-16 | **Sudah** (2026-12-15): lihat [keputusan-terbuka.md](keputusan-terbuka.md). OD-02 untuk dua UPTD dan konfirmasi OD-04, OD-16 ke bagian keuangan tetap dicatat di sana | - |
| Tinjauan ancaman oleh orang selain penyusun | **Belum** | Peninjau |
| DPIA disetujui | **Belum** | Pengendali data dan bagian hukum |
| Definisi selesai tingkat issue disepakati | **Sudah** (2026-12-15): [paket tinjauan](riset/k08-paket-tinjauan.md) §1, dipilih pemilik produk | - |

Tambahan untuk slice E1, yang punya gerbang sendiri:

| Butir | Keadaan | Yang dibutuhkan |
| --- | --- | --- |
| OD-13: penerima akun, dasar, dan cara masuk | **Belum**; ada posisi kerja pemilik (17 Desember 2026), dasar untuk RT dan RW serta cara masuk tanpa e-mail belum | Pendapat bagian hukum |
| Daftar kegiatan yang tidak boleh dibagikan | **Belum** | Dinas, dari usulan SOP-005 |
| Uji UXT-007 dan UXT-008 dengan perangkat desa | **Belum** | Satu kecamatan yang bersedia |
| DPIA-002 disetujui | **Belum** | Pengendali data dan bagian hukum |

Tambahan untuk slice E2, yang juga punya gerbang sendiri:

| Butir | Keadaan | Yang dibutuhkan |
| --- | --- | --- |
| OD-17 sampai OD-20 | OD-18 dan OD-19 **sudah** (17 Desember 2026). OD-17 dan OD-20 **belum**; ada sikap sementara pemilik | Pendapat tertulis bagian hukum dan dinas kearsipan (#156), jawaban Diskominfo (#157) |
| Salinan kontrak dicocokkan dengan layanan pengembangan BSrE | **Belum** | Kredensial pengembangan |
| Spesifikasi antarmuka SRIKANDI | **Belum**; hanya menahan adaptor `api` | ANRI |
| Uji UXT-009 dan UXT-010 | **Belum** | Satu kepala lembaga, satu operator |

## 3. Artefak bersyarat

| Artefak | Perlu? | Keadaan |
| --- | --- | --- |
| Algoritma lengkap | Ya: uang, status, konkurensi | Ada, [algoritma.md](algoritma.md) |
| Model proses | Ya: lima pelaku | Ada, BPM-001 |
| SOP | Ya: dijalankan manusia | SOP-001 sampai SOP-007 draf, belum disahkan |
| Validasi konsumen tanpa layar | Tidak: semua operasi SSK dipakai layar | N/A |

## 4. Aturan setelah lolos

Perubahan spesifikasi setelah Gerbang 9 kembali melewati gerbang ini untuk bagian yang berubah. Kode tidak boleh mendahului spesifikasinya.

## Changelog

### 2026-12-17 - v0.2.0

- Pengecualian pemilik (ADR-SSK-0014): kode S1 dimulai; gerbang tetap belum lolos, butir non-teknis pindah ke Gerbang 15.

### 2026-12-17 - v0.1.3

- Slice E1 dan E2: OD-18 dan OD-19 diputuskan; OD-13 posisi kerja; OD-17 dan OD-20 sikap sementara menunggu pihak luar.

### 2026-12-15 - v0.1.2

- Baris keputusan: OD-01 juga diputuskan (#148), sehingga kesebelas OD butir ini sudah diputuskan.

### 2026-12-15 - v0.1.1

- Butir definisi selesai tingkat issue: disepakati pemilik produk lewat dialog pilihan baku. Butir lain tetap belum.
- Baris keputusan: OD-02, OD-03, OD-04, OD-05, OD-06, OD-08, OD-10, OD-14, OD-15, dan OD-16 sudah diputuskan (#150).

### 2026-12-15 - v0.1.0

- Versi awal.
