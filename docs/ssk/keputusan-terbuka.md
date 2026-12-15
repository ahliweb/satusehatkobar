# Keputusan terbuka

## Metadata

- Version: `v0.1.1`
- Last updated: `2026-12-15`
- Changeset: `OD-01 diputuskan; usulan OD-05 menautkan ringkasan Perbup 12/2025.`

Selama sebuah baris belum diputuskan, dokumen lain memakai usulannya dan menandainya sebagai usulan. Kolom Menahan menunjukkan gerbang yang tidak dapat lolos tanpanya.

| ID | Pertanyaan | Usulan | Menahan |
| --- | --- | --- | --- |
| OD-01 | Apa pembagian tugas SSK dan SRIKANDI, dan mana yang memberi nomor? | SSK mengurus permohonan dan persetujuan. Penomoran mengikuti jalur lembaga di [integrasi.md](integrasi.md): SSK untuk kertas, SRIKANDI bila lembaga sudah memakainya | Gerbang 9 |
| OD-02 | Siapa saja penyetuju di dinas, puskesmas, rumah sakit, instalasi farmasi, dan laboratorium? | Alur per tingkat di [katalog organisasi](katalog/organisasi.md). Dua UPTD terakhir menunggu naskah peraturannya | Gerbang 9 |
| OD-03 | Bagaimana pola nomor resmi, dan apakah buku manual tetap berjalan? | Satu urutan per unit, jenis, dan tahun; buku manual ditutup saat SSK mulai. Perbup 7/2025 tidak mengatur polanya. Kode klasifikasi: 094 menurut Perbup 12/2020, atau susunan Permendagri 83/2022 | Gerbang 9 |
| OD-04 | SPD diterbitkan Pejabat Pembuat Komitmen (Perbup 7/2025) atau Pengguna Anggaran dan kuasanya (Perbup 2/2024)? Perlukah SPD untuk tugas tanpa biaya? | PPK, mengikuti peraturan yang lebih baru; tanpa biaya tanpa SPD. Istilah resminya sudah pasti: Surat Perjalanan Dinas (SPD) | Gerbang 9 |
| OD-05 | Sumber dana, kode rekening, dan harga satuan apa yang berlaku? | Daftar pilihan yang diisi admin; belum dibandingkan otomatis. Perbup 12/2025 sudah dibaca ([ringkasan](riset/k04-standar-harga-satuan.md)): Lampiran I batas tertinggi, Lampiran II estimasi, tanpa kode rekening | Gerbang 9 |
| OD-06 | Siapa menyetujui bila kepala UPTD atau kepala dinas sendiri bertugas? | Kepala UPTD: kepala dinas, karena bertanggung jawab kepadanya (Perbup 79/2022 Pasal 22). Kepala dinas: ST perjalanan dinasnya ditandatangani Bupati (Perbup 2/2024 Pasal 6), jadi dibuat di luar SSK | Gerbang 9 |
| OD-07 | Adakah jalur mendesak, dan berapa batas tunggu tiap langkah? | Tidak ada jalan pintas; hanya penanda terlambat | Gerbang 15 |
| OD-08 | Bolehkah dua perjalanan berbiaya bersambung di tanggal yang sama? | Tidak. Perbup 2/2024 Pasal 42 membebankan kerugian akibat perjalanan rangkap kepada pelakunya | Gerbang 9 |
| OD-09 | Berapa lama tiap arsip disimpan menurut jadwal retensi daerah? | Lihat [dpia.md](dpia.md) §5; penghapusan otomatis mati | Gerbang 15 |
| OD-10 | Siapa pengendali data, pejabat pelindungan data, dan apa dasar hukumnya? | Dinas sebagai pengendali; diperiksa bagian hukum | Gerbang 9 |
| OD-11 | Apakah MFA wajib bagi pejabat, operator, dan admin? | Ya | Gerbang 15 |
| OD-12 | Berapa kekritisan, jumlah pengguna, dan sasaran layanan? | Important; angka di [blueprint.md](blueprint.md) §6 | Gerbang 15 |
| OD-13 | Lembaga dan jabatan mana yang mendapat akun mitra, atas dasar apa, dan bagaimana masuknya bila tanpa e-mail? | Mulai dari kecamatan dan desa pada wilayah pilot; RW dan RT menyusul; pusat dan provinsi hanya rekap | Gerbang 9 slice E1 |
| OD-14 | Apakah RSUD Sultan Imanuddin juga memakai SSK? | Di luar lingkup sampai diminta; jenis unit rumah sakit sudah mendukungnya | Gerbang 9 |
| OD-15 | Apakah puskesmas tetap memiliki kepala tata usaha, dan bagaimana nasib poskesdes? | Keduanya didukung sebagai usulan; Permenkes 19/2024 tidak menyebut keduanya dalam susunan | Gerbang 9 |
| OD-16 | Siapa menandatangani ST perjalanan dinas pegawai UPTD: kepala UPTD atau kepala dinas? | Kepala UPTD, menurut wewenang di Perbup 7/2025 Lampiran II. Bila harus kepala dinas, alur UPTD mendapat satu langkah tambahan | Gerbang 9 |
| OD-17 | Bolehkah naskah dinas elektronik dibuat di SSK menurut Perbup 7/2025 Pasal 17, atau harus di SRIKANDI? | Jalur TTE lewat SSK tetap mati sampai ada pendapat tertulis | Gerbang 9 slice E2 |
| OD-18 | Bagaimana pejabat di tempat tujuan mengesahkan SPD bila suratnya elektronik? | SPD tetap kertas; TTE hanya untuk ST | Gerbang 9 slice E2 |
| OD-19 | Pejabat membuktikan kehendaknya dengan OTP lewat e-mail atau dengan passphrase? | OTP, dengan e-mail dinas | Gerbang 9 slice E2 |
| OD-20 | Siapa memasang dan mengelola Esign Client Service, dan siapa mengurus izin BSrE serta ANRI? | Diskominfo; dinas kesehatan sebagai pemakai | Gerbang 9 slice E2 |

## Cara mencatat keputusan

Tambahkan baris di bawah. Jangan menghapus pertanyaannya. Keputusan yang mengubah rancangan juga memperbarui ADR terkait.

| ID | Keputusan | Oleh | Tanggal | Bukti |
| --- | --- | --- | --- | --- |
| OD-01 | Per jalur lembaga: persetujuan selalu di SSK; nomor diberi SSK untuk jalur kertas dan TTE lewat SSK, dan diberi SRIKANDI bagi lembaga yang sudah memakainya. Sama dengan usulan; ADR-SSK-0012 dan [integrasi.md](integrasi.md) §1 tidak berubah | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#148](https://github.com/ahliweb/satusehatkobar/issues/148) |

## Changelog

### 2026-12-15 - v0.1.1

- OD-01 diputuskan pemilik: nomor per jalur lembaga (#148).
- OD-05: usulan menautkan ringkasan Perbup 12/2025 (#149). Usulan dan keputusan tidak berubah.

### 2026-12-15 - v0.1.0

- Versi awal.
