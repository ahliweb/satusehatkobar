# Asal konsep

## Metadata

- Version: `v0.1.1`
- Last updated: `2026-12-17`
- Changeset: `Angka target ditetapkan pemilik sebagai sasaran (OD-12). Sebelumnya: pemetaan konsep lama ke spesifikasi baru.`

Repo ini pernah berisi rancangan SSK di atas AWCMS-Micro. Pemilik memutuskan pada 15 Desember 2026 untuk mengambil konsepnya saja dan membangun ulang di atas awcms-one. Pohon lama dapat dibaca di commit `d5bda16fb4e58809e280a310f6baf04acef3bc21`. Tidak ada kode lama yang dibawa.

## 1. Yang diambil

| Konsep lama | Bentuk baru |
| --- | --- |
| Alur agenda, ST, SPPD, persetujuan, dokumen, bukti, SPM, arsip, publikasi | Kapabilitas CAP-01 sampai CAP-11; CAP-12 sampai CAP-14 baru |
| Persetujuan dapat dikonfigurasi | Kebijakan berversi per tingkat organisasi (REQ-014, REQ-032) |
| Persetujuan akhir tidak dapat dilewati | REQ-016, ditegakkan saat kebijakan diterbitkan |
| ST tidak berbiaya melewati keuangan | REQ-015, dengan arti yang diperjelas di bawah |
| Templat naskah berversi | REQ-025, REQ-029 |
| Cakupan unit untuk semua data | REQ-033, ditambah RLS di database |
| Aplikasi tidak memuat data klinis pasien | Batas produk di [blueprint.md](blueprint.md) §2 |

## 2. Yang diubah

| Rancangan lama | Masalah | Keputusan baru |
| --- | --- | --- |
| Penyetuju ditentukan oleh peran | Peran tidak tahu siapa yang sedang menjabat, Plt, atau Plh | Register pejabat bertanggal (REQ-017, REQ-031) |
| 17 peran | Banyak yang berbeda nama saja | 6 peran internal dan 1 peran mitra; wewenang memutuskan berasal dari jabatan |
| Diagram status membuat ST tidak berbiaya melewati keuangan **dan** Kepala Dinas, sedangkan data awalnya tidak | Dua arti yang bertentangan | Hanya keuangan yang dilewati |
| Istilah SPPD | Istilah yang umum dipakai sekarang SPD (Surat Perjalanan Dinas) | SPD di antarmuka; sama dengan Perbup 7/2025 |
| Dokumen dirender dari data terkini | Mutasi pegawai mengubah surat lama | Cuplikan beku (REQ-025) |
| Retensi ST berbeda antar dokumen ("dinilai kembali" dan "musnah") | Tidak ada satu sumber | Usulan tunggal, menunggu jadwal retensi resmi (OD-09) |

## 3. Yang tidak ada di konsep lama

Lima hal ini tidak diatur sama sekali, padahal menyangkut uang dan keabsahan surat:

1. **Pemisahan tugas.** Apakah kepala bidang boleh menyetujui perjalanannya sendiri (REQ-018).
2. **Tanggal tumpang tindih.** Seorang pegawai pada dua perjalanan berbiaya di hari yang sama (REQ-010).
3. **Nasib nomor surat yang dibatalkan** (REQ-024).
4. **Keputusan atas isi yang sudah berubah** (REQ-011).
5. **Pengembalian dan putaran ulang** yang mempertahankan riwayat (REQ-020).

## 4. Yang ditinggalkan

- Lapisan teknis lama: Cloudflare Worker, D1, plugin EmDash, dan seluruh migrasinya.
- Angka target 200 pengguna aktif, 10.000 dokumen per tahun, dan ketersediaan 99,5% dibawa sebagai **asumsi yang belum diukur**; pemilik menetapkannya sebagai sasaran pada 17 Desember 2026 (OD-12).
- Rujukan peraturan lama diganti; lihat [regulasi-dan-standar.md](regulasi-dan-standar.md) §1.

## Changelog

### 2026-12-17 - v0.1.1

- Angka target menjadi sasaran yang ditetapkan pemilik (OD-12).

### 2026-12-15 - v0.1.0

- Versi awal.
