# Gerbang 9: kesiapan sebelum kode

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Pemeriksaan awal slice S1. Hasil: belum lolos.`

**Hasil 15 Desember 2026: belum lolos.** Halaman ini persiapan, bukan berita acara. Berita acara dibuat orang yang berwenang setelah semua butir terbukti.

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

Rancangan sistem menemukan tujuh celah platform ([system-design.md](system-design.md) §10). Masing-masing punya issue, tetapi ADR-SSK-0002 sampai 0008 masih menunggu persetujuan pemilik.

## 2. Butir yang memerlukan orang

| Butir | Keadaan | Yang dibutuhkan |
| --- | --- | --- |
| Uji usabilitas dengan pegawai | **Belum** | Pemilik menunjuk moderator dan peserta |
| Keputusan OD-01 sampai OD-06, OD-08, OD-10 | **Belum** | Keputusan pemilik dan dinas |
| Tinjauan ancaman oleh orang selain penyusun | **Belum** | Peninjau |
| DPIA disetujui | **Belum** | Pengendali data dan bagian hukum |
| Definisi selesai tingkat issue disepakati | **Belum** | Pemilik |

## 3. Artefak bersyarat

| Artefak | Perlu? | Keadaan |
| --- | --- | --- |
| Algoritma lengkap | Ya: uang, status, konkurensi | Ada, [algoritma.md](algoritma.md) |
| Model proses | Ya: lima pelaku | Ada, BPM-001 |
| SOP | Ya: dijalankan manusia | Draf, belum disahkan |
| Validasi konsumen tanpa layar | Tidak: semua operasi dipakai layar | N/A |

## 4. Aturan setelah lolos

Perubahan spesifikasi setelah Gerbang 9 kembali melewati gerbang ini untuk bagian yang berubah. Kode tidak boleh mendahului spesifikasinya.

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
