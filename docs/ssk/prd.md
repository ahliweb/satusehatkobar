# PRD

## Metadata

- Version: `v0.1.1`
- Last updated: `2026-12-16`
- Changeset: `Tabel tarif bertanggal dicatat sebagai pekerjaan setelah S1 (OD-05, #152).`

Kebutuhan lengkap, kalimat normatif, dan skenario ujinya ada di [katalog kebutuhan](katalog/kebutuhan.md). Halaman ini menjelaskan mengapa lingkupnya demikian.

## 1. Pengguna

| Persona | Yang ingin diselesaikan | Yang membuatnya berhenti memakai |
| --- | --- | --- |
| Pegawai pemohon dan pelaksana | ST terbit sebelum berangkat | Harus mengisi data yang sudah diketahui sistem |
| Pejabat unit | Yakin kegiatan perlu dan orangnya tersedia | Antrean tanpa konteks |
| Petugas keuangan | Tidak ada biaya ganda | Angka berubah setelah diperiksa |
| Pejabat akhir | Memutuskan dan menandatangani cepat dari ponsel | Harus membuka banyak halaman |
| Penerbit SPD | SPD benar sebelum ditandatangani | Namanya tercetak tanpa penetapan yang sah |
| Operator surat | Nomor dan format benar | Nomor bentrok dengan buku manual |
| Admin organisasi | Pejabat dan alur tetap mutakhir | Perubahan membutuhkan pengembang |
| Auditor | Menelusuri keputusan | Catatan dapat diubah |
| Perangkat wilayah (camat, kepala desa, lurah, ketua RW, ketua RT) | Tahu kegiatan sebelum petugas datang | Harus mengingat kata sandi untuk hal yang jarang |
| Pemantau (pusat, provinsi, kabupaten) | Melihat sebaran kegiatan | Angkanya tidak dapat dijelaskan asalnya |

## 2. Lingkup per slice

| Slice | Isi | Kapabilitas | Keadaan |
| --- | --- | --- | --- |
| S1 | Agenda sampai dokumen ST dan SPD | CAP-01 sampai CAP-06 | Spesifikasi draf |
| S2 | Laporan, bukti, dan jurnal pegawai | CAP-07 | Konsep |
| S3 | Arsip dan retensi | CAP-08 | Konsep |
| S4 | Dasbor dan capaian SPM | CAP-09 | Konsep |
| S5 | Draf publikasi kegiatan | CAP-10 | Konsep |
| S6 | Integrasi | CAP-11 | Konsep |
| E1 | Akses non-publik bagi pemangku kepentingan dari pusat sampai RT | CAP-12 | Spesifikasi draf |
| E2 | Naskah elektronik: TTE BSrE dan SRIKANDI | CAP-13, CAP-14 | Spesifikasi draf |

E1 dapat dibangun segera setelah S1, karena hanya memerlukan agenda dan unit. Ia punya Gerbang 9 sendiri supaya keputusan OD-13 tidak menahan S1. E2 juga punya gerbang sendiri, karena bergantung pada izin BSrE, Diskominfo, dan ANRI.

## 3. Di luar slice S1

- Tanda tangan elektronik. S1 memakai cetak, tanda tangan basah, lalu unggah pindaian ([ADR-SSK-0005](adr/0005-dokumen-cuplikan-dan-cetak.md)). TTE dan SRIKANDI ada di slice E2 ([integrasi.md](integrasi.md)).
- Pengiriman WhatsApp dan e-mail. Tugas tampil di Beranda; notifikasi perangkat lewat Web Push bersifat opsional.
- Pertanggungjawaban biaya (SPJ) dan pembayaran. Perbup 2/2024 Pasal 38 memberi batas lima hari kerja setelah pulang; laporannya masuk slice S2.
- Impor data pegawai massal dari sistem lain.
- Keluhan, usulan, atau pesan dari mitra wilayah. Itu kanal lain dengan kewajiban lain.
- Perbandingan biaya dengan standar harga satuan. Pada S1 sumber dana dan kode rekening berupa daftar pilihan yang diisi admin (OD-05). Tabel tarif bertanggal dengan batas Lampiran I dan pembanding Lampiran II Perbup 12/2025 menjadi pekerjaan setelah S1.

## 4. Ukuran keberhasilan

| Ukuran | Sumber | Nilai awal | Sasaran |
| --- | --- | --- | --- |
| Median lama dari pengajuan sampai terbit | garis waktu ST | belum diukur | (ditetapkan pemilik; belum ditetapkan) |
| Persentase ST terbit sebelum tanggal berangkat | ST dan dokumen | belum diukur | (ditetapkan pemilik; belum ditetapkan) |
| Rata-rata putaran per ST | putaran | belum diukur | (ditetapkan pemilik; belum ditetapkan) |
| Nomor ganda | buku nomor | belum diukur | 0 |
| Pelanggaran pemisahan tugas | buku keputusan | belum diukur | 0 |
| Jadwal yang ditandai diterima sebelum hari kegiatan (E1) | tanda terima | belum diukur | (ditetapkan pemilik; belum ditetapkan) |

Nilai awal perlu diambil dari proses manual **sebelum** pilot. Tanpa itu, dampak SSK tidak dapat dibuktikan.

## Changelog

### 2026-12-16 - v0.1.1

- Perbandingan biaya dengan standar harga satuan dicatat sebagai pekerjaan setelah S1 menurut OD-05 (#152).

### 2026-12-15 - v0.1.0

- Versi awal.
