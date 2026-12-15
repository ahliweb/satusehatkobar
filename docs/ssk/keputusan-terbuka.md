# Keputusan terbuka

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `15 keputusan yang tidak dapat diambil agen atau pengembang.`

Selama sebuah baris belum diputuskan, dokumen lain memakai usulannya dan menandainya sebagai usulan. Kolom Menahan menunjukkan gerbang yang tidak dapat lolos tanpanya.

| ID | Pertanyaan | Usulan | Menahan |
| --- | --- | --- | --- |
| OD-01 | Apa pembagian tugas SSK dan SRIKANDI, dan mana yang memberi nomor? | SSK mengurus permohonan dan persetujuan; naskah resmi mengikuti SRIKANDI bila daerah sudah memakainya | Gerbang 9 |
| OD-02 | Siapa saja penyetuju di dinas, puskesmas, rumah sakit, instalasi farmasi, dan laboratorium? | Alur per tingkat di [katalog organisasi](katalog/organisasi.md). Dua UPTD terakhir menunggu naskah peraturannya | Gerbang 9 |
| OD-03 | Bagaimana pola nomor resmi, dan apakah buku manual tetap berjalan? | Satu urutan per unit, jenis, dan tahun; buku manual ditutup saat SSK mulai | Gerbang 9 |
| OD-04 | Siapa yang menandatangani SPD, dan apa istilah resmi daerah? | SPD ditandatangani pejabat berwenang anggaran, ST oleh pejabat akhir | Gerbang 9 |
| OD-05 | Sumber dana, kode rekening, dan harga satuan apa yang berlaku? | Daftar pilihan yang diisi admin; belum dibandingkan otomatis | Gerbang 9 |
| OD-06 | Siapa menyetujui bila kepala UPTD atau kepala dinas sendiri bertugas? | Kepala UPTD: kepala dinas, karena bertanggung jawab kepadanya (Perbup 79/2022 Pasal 22). Kepala dinas: menunggu aturan daerah | Gerbang 9 |
| OD-07 | Adakah jalur mendesak, dan berapa batas tunggu tiap langkah? | Tidak ada jalan pintas; hanya penanda terlambat | Gerbang 15 |
| OD-08 | Bolehkah dua perjalanan berbiaya bersambung di tanggal yang sama? | Tidak | Gerbang 9 |
| OD-09 | Berapa lama tiap arsip disimpan menurut jadwal retensi daerah? | Lihat [dpia.md](dpia.md) §5; penghapusan otomatis mati | Gerbang 15 |
| OD-10 | Siapa pengendali data, pejabat pelindungan data, dan apa dasar hukumnya? | Dinas sebagai pengendali; diperiksa bagian hukum | Gerbang 9 |
| OD-11 | Apakah MFA wajib bagi pejabat, operator, dan admin? | Ya | Gerbang 15 |
| OD-12 | Berapa kekritisan, jumlah pengguna, dan sasaran layanan? | Important; angka di [blueprint.md](blueprint.md) §6 | Gerbang 15 |
| OD-13 | Lembaga dan jabatan mana yang mendapat akun mitra, atas dasar apa, dan bagaimana masuknya bila tanpa e-mail? | Mulai dari kecamatan dan desa pada wilayah pilot; RW dan RT menyusul; pusat dan provinsi hanya rekap | Gerbang 9 slice E1 |
| OD-14 | Apakah RSUD Sultan Imanuddin juga memakai SSK? | Di luar lingkup sampai diminta; jenis unit rumah sakit sudah mendukungnya | Gerbang 9 |
| OD-15 | Apakah puskesmas tetap memiliki kepala tata usaha, dan bagaimana nasib poskesdes? | Keduanya didukung sebagai usulan; Permenkes 19/2024 tidak menyebut keduanya dalam susunan | Gerbang 9 |

## Cara mencatat keputusan

Tambahkan baris di bawah. Jangan menghapus pertanyaannya. Keputusan yang mengubah rancangan juga memperbarui ADR terkait.

| ID | Keputusan | Oleh | Tanggal | Bukti |
| --- | --- | --- | --- | --- |
| - | belum ada | - | - | - |

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
