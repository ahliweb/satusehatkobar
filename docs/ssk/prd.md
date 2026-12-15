# PRD

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 2: ruang lingkup, persona, dan ukuran keberhasilan.`

Kebutuhan lengkap, kalimat normatif, dan skenario ujinya ada di [katalog kebutuhan](katalog/kebutuhan.md). Halaman ini menjelaskan mengapa lingkupnya demikian.

## 1. Pengguna

| Persona | Yang ingin diselesaikan | Yang membuatnya berhenti memakai |
| --- | --- | --- |
| Pegawai pemohon dan pelaksana | ST terbit sebelum berangkat | Harus mengisi data yang sudah diketahui sistem |
| Pejabat unit | Yakin kegiatan perlu dan orangnya tersedia | Antrean tanpa konteks |
| Petugas keuangan | Tidak ada biaya ganda | Angka berubah setelah diperiksa |
| Pejabat akhir | Memutuskan cepat dari ponsel | Harus membuka banyak halaman |
| Operator surat | Nomor dan format benar | Nomor bentrok dengan buku manual |
| Admin organisasi | Pejabat dan alur tetap mutakhir | Perubahan membutuhkan pengembang |
| Auditor | Menelusuri keputusan | Catatan dapat diubah |

## 2. Lingkup per slice

| Slice | Isi | Kapabilitas | Keadaan |
| --- | --- | --- | --- |
| S1 | Agenda sampai dokumen ST dan SPD | CAP-01 sampai CAP-06 | Spesifikasi draf |
| S2 | Laporan, bukti, dan jurnal pegawai | CAP-07 | Konsep |
| S3 | Arsip dan retensi | CAP-08 | Konsep |
| S4 | Dasbor dan capaian SPM | CAP-09 | Konsep |
| S5 | Draf publikasi kegiatan | CAP-10 | Konsep |
| S6 | Integrasi | CAP-11 | Konsep |

## 3. Di luar slice S1

- Tanda tangan elektronik. S1 memakai cetak, tanda tangan basah, lalu unggah pindaian ([ADR-SSK-0005](adr/0005-dokumen-cuplikan-dan-cetak.md)).
- Pengiriman WhatsApp dan e-mail. Tugas tampil di Beranda; notifikasi perangkat lewat Web Push bersifat opsional.
- Pertanggungjawaban biaya (SPJ) dan pembayaran.
- Impor data pegawai massal dari sistem lain.
- Perbandingan biaya dengan standar harga satuan. Aturan dan tabelnya menunggu OD-05.

## 4. Ukuran keberhasilan

| Ukuran | Sumber | Nilai awal | Sasaran |
| --- | --- | --- | --- |
| Median lama dari pengajuan sampai terbit | garis waktu ST | belum diukur | (ditetapkan pemilik; belum ditetapkan) |
| Persentase ST terbit sebelum tanggal berangkat | ST dan dokumen | belum diukur | (ditetapkan pemilik; belum ditetapkan) |
| Rata-rata putaran per ST | putaran | belum diukur | (ditetapkan pemilik; belum ditetapkan) |
| Nomor ganda | buku nomor | belum diukur | 0 |
| Pelanggaran pemisahan tugas | buku keputusan | belum diukur | 0 |

Nilai awal perlu diambil dari proses manual **sebelum** pilot. Tanpa itu, dampak SSK tidak dapat dibuktikan.

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
