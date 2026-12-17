# Keputusan terbuka

## Metadata

- Version: `v0.4.0`
- Last updated: `2026-12-17`
- Changeset: `Keputusan pemilik 2026-12-17 (ketiga): OD-18 dan OD-19 diterima sesuai usulan; OD-13 sebagai posisi kerja dan OD-17 serta OD-20 sebagai sikap sementara, ketiganya menunggu pihak luar. Sebelumnya: OD-07, OD-12, OD-11, OD-21, OD-23 bagian foto, OD-24.`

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
| OD-21 | Apa dasar pemrosesan data tamu, siapa pengendalinya, dan apa isi pemberitahuan privasinya? Apakah nomor HP wajib? | Dinas sebagai pengendali, sama dengan OD-10; dasar pelaksanaan tugas dan kewenangan; nomor HP wajib karena kolom buku tamu yang berlaku memuatnya. Diperiksa bagian hukum | Gerbang 9 slice T1 |
| OD-22 | Berapa lama baris kunjungan, nomor HP, dan tanda tangan disimpan? | Nomor HP dan tanda tangan dihapus lebih dulu daripada baris kunjungan; rekap angka tetap. Foto tamu dihapus lebih dulu lagi (urutan diputuskan di OD-23). Angkanya mengikuti jadwal retensi daerah (OD-09). Perbup 9/2020 mewajibkan pemusnahan arsip lewat panitia dan berita acara; apakah buku tamu termasuk arsip ditanyakan ke dinas kearsipan ([K/04 tata kearsipan](riset/k04-tata-kearsipan.md) bagian 4) | Gerbang 15 slice T1 |
| OD-23 | Berapa batas percobaan kata sandi, masa sesi tamu, dan jadwal ganti kata sandi? Apakah foto tamu dipakai? | Nilai ditetapkan pemilik setelah pilot; foto tidak dipakai | Gerbang 9 slice T1 |
| OD-24 | Siapa memegang peran petugas buku tamu di setiap titik, termasuk satpam yang bukan ASN? | Ditunjuk admin lembaga per titik, bertanggal akhir seperti akun lain | Gerbang 9 slice T1 |

## Cara mencatat keputusan

Tambahkan baris di bawah. Jangan menghapus pertanyaannya. Keputusan yang mengubah rancangan juga memperbarui ADR terkait.

| ID | Keputusan | Oleh | Tanggal | Bukti |
| --- | --- | --- | --- | --- |
| OD-01 | Per jalur lembaga: persetujuan selalu di SSK; nomor diberi SSK untuk jalur kertas dan TTE lewat SSK, dan diberi SRIKANDI bagi lembaga yang sudah memakainya. Sama dengan usulan; ADR-SSK-0012 dan [integrasi.md](integrasi.md) §1 tidak berubah | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#148](https://github.com/ahliweb/satusehatkobar/issues/148) |
| OD-06 | Kepala UPTD yang bertugas disetujui kepala dinas. ST perjalanan dinas kepala dinas ditandatangani Bupati dan dibuat di luar SSK. Sama dengan usulan; ALG-003 dan katalog organisasi tidak berubah | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-08 | Dua perjalanan berbiaya untuk pegawai yang sama tidak boleh bersentuhan tanggal; tanggal yang bersentuhan dihitung bentrok dan ditolak `MEMBER_CONFLICT`. Sama dengan usulan; ALG-005 tidak berubah | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-14 | RSUD Sultan Imanuddin di luar lingkup SSK sampai ada permintaan. Jenis unit rumah sakit tetap didukung sehingga dapat ditambahkan lewat data dan alur. Sama dengan usulan | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-15 | Kepala tata usaha puskesmas dan poskesdes tetap didukung sebagai jenis unit opsional; tiap puskesmas boleh memakai atau tidak, dan tanpa kepala TU langkahnya diisi penanggung jawab klaster manajemen. Sama dengan usulan; status baris di katalog organisasi diperbarui di #152 | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-02 | Alur persetujuan usulan untuk dinas, puskesmas, dan RS Pratama Kutaringin diterima seperti di katalog organisasi. Alur UPTD Instalasi Farmasi dan UPTD Laboratorium Kesehatan tetap usulan sampai naskah pembentukannya ada (#154) | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-03 | SSK memberi nomor dari satu urutan per unit, jenis naskah, dan tahun; buku manual ditutup saat SSK mulai dipakai; nomor darurat diambil dari urutan terpisah. Kode klasifikasi (Perbup 12/2020 atau Permendagri 83/2022) tetap pengaturan lembaga dan belum diputuskan; ALG-004 tidak berubah | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-04 | SPD diterbitkan Pejabat Pembuat Komitmen menurut Perbup 7/2025; ST tanpa biaya tidak mendapat SPD. Templat PA/KPA (Perbup 2/2024) tetap disiapkan sebagai cadangan. Sama dengan usulan; dianjurkan dikonfirmasi ke bagian keuangan dinas | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-05 | Pada S1, sumber dana dan kode rekening berupa daftar pilihan yang diisi admin, tanpa pemeriksaan tarif otomatis. Tabel tarif bertanggal dengan batas Lampiran I dan pembanding Lampiran II Perbup 12/2025 menyusul di irisan berikutnya. Isi daftar diminta dari bagian keuangan dinas | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-10 | Dinas Kesehatan sebagai pengendali data; pejabat pelindungan data pribadi ditunjuk kepala dinas; dasar pemrosesan: pelaksanaan tugas dan kewenangan pengendali menurut peraturan. Sama dengan usulan DPIA §3. Penunjukan pejabatnya dan persetujuan DPIA-001 tetap tindakan kepala dinas dan bagian hukum | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-16 | ST perjalanan dinas pegawai UPTD ditandatangani kepala UPTD menurut Perbup 7/2025 Lampiran II. Templat dengan kepala dinas sebagai penanda tangan (Perbup 2/2024 Pasal 6) disiapkan sebagai cadangan. Sama dengan usulan; dianjurkan dikonfirmasi ke bagian hukum | Pemilik produk | 2026-12-15 | Pilihan pada dialog pilihan baku, dicatat di [#150](https://github.com/ahliweb/satusehatkobar/issues/150); bahan di [lembar keputusan](riset/k05-lembar-keputusan.md) |
| OD-11 | MFA saat masuk wajib bagi peran `pejabat` dan `admin_lembaga`; tidak wajib bagi `operator_surat`, yang masuk dengan kata sandi. Berbeda dari usulan (usulan: wajib juga bagi operator). Akibatnya akun operator yang menerbitkan nomor dan dokumen hanya dilindungi kata sandi; verifikasi ulang (bagian 4 [kendali akses](access-control.md)) tetap berlaku untuk tindakan berisiko | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-21 | Data tamu: Dinas Kesehatan sebagai pengendali (sama dengan OD-10), dasar pemrosesan pelaksanaan tugas dan kewenangan, nomor HP wajib. Sama dengan usulan. Isi pemberitahuan privasi tetap diperiksa bagian hukum sebelum pilot | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-23 | Bagian foto saja: foto tamu **dipakai dan wajib** pada kedua saluran (difoto petugas di meja, atau swafoto tamu lewat QR); dilihat petugas buku tamu, auditor, dan pegawai yang dituju; dihapus lebih dulu daripada nomor HP dan tanda tangan, angkanya (ditetapkan pemilik; belum ditetapkan). Berbeda dari usulan (usulan: foto tidak dipakai). Tamu yang menolak difoto tidak dapat dicatat di SSK. Batas percobaan kata sandi, masa sesi tamu, dan jadwal ganti kata sandi **belum diputuskan**. Rinciannya di [buku-tamu.md](buku-tamu.md) dan DPIA-003 | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku (empat pertanyaan rincian foto) |
| OD-24 | Petugas buku tamu, termasuk satpam yang bukan ASN, ditunjuk admin lembaga per titik dengan akun bertanggal akhir seperti akun lain. Sama dengan usulan | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-07 | Tidak ada jalur mendesak yang melewati persetujuan. Langkah yang belum diputus **2 hari kerja** (Senin sampai Jumat) sejak terbuka ditandai terlambat di Beranda dan antrean; pejabat yang berhalangan digantikan Plh. Angka dapat diubah sesudah pilot. Angka 2 hari kerja berasal dari opsi dialog, bukan dari usulan tertulis sebelumnya (usulan hanya menyebut penanda terlambat tanpa angka). Hari libur nasional belum dihitung karena SSK belum punya kalender libur | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-12 | Usulan [blueprint.md](blueprint.md) bagian 6 dan 7 diterima apa adanya: kekritisan **important**; p95 baca 500 ms pada 200 pengguna aktif; ketersediaan 99,5% per bulan pada jam kerja; RPO 24 jam; RTO 8 jam kerja. Semua angka belum diukur dan dibuktikan sebelum Gerbang 15 | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-13 | **Posisi kerja**, bukan keputusan final: akun mitra mulai dari kecamatan dan desa di wilayah pilot; RW dan RT menyusul; pusat dan provinsi hanya melihat rekap. Dasar pemrosesan untuk ketua RT dan RW serta cara masuk tanpa e-mail **masih menunggu pendapat bagian hukum**, jadi Gerbang 9 slice E1 tetap tertahan | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-17 | **Sikap sementara**, menunggu pendapat tertulis (#156): jalur TTE lewat SSK tetap mati. Ini bukan jawaban atas pertanyaan hukumnya | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-18 | SPD tetap kertas karena halaman belakangnya disahkan pejabat di tempat tujuan; TTE hanya untuk ST. Sama dengan usulan. Berlaku bila jalur TTE dinyalakan (OD-17) | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-19 | Pejabat membuktikan kehendaknya untuk TTE dengan OTP lewat e-mail dinas. Sama dengan usulan. Berlaku bila jalur TTE dinyalakan (OD-17) | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |
| OD-20 | **Sikap sementara**, menunggu jawaban tertulis Diskominfo (#157): Diskominfo diusulkan memasang dan mengelola Esign Client Service serta mengurus izin BSrE dan ANRI; dinas kesehatan sebagai pemakai. Belum disetujui Diskominfo | Pemilik produk | 2026-12-17 | Pilihan pada dialog pilihan baku |

## Changelog

### 2026-12-17 - v0.4.0

- OD-13 (posisi kerja), OD-17 dan OD-20 (sikap sementara), OD-18 dan OD-19 (sesuai usulan) dicatat dari dialog pilihan baku. Usulan OD-22 menautkan temuan Perbup 9/2020 tentang pemusnahan arsip. OD-13, OD-17, dan OD-20 tetap menunggu bagian hukum, dinas kearsipan, dan Diskominfo.

### 2026-12-17 - v0.3.0

- OD-07 dan OD-12 diputuskan pemilik lewat dialog pilihan baku. Angka OD-23 (percobaan, sesi, ganti kata sandi) tetap ditetapkan sesudah pilot, sesuai usulan; dipilih lagi pada dialog yang sama.

### 2026-12-17 - v0.2.0

- OD-11, OD-21, OD-23 (bagian foto), dan OD-24 diputuskan pemilik lewat dialog pilihan baku. OD-11 dan OD-23 berbeda dari usulannya. Angka OD-23 (percobaan, sesi, ganti kata sandi) dan masa simpan foto tetap terbuka.

### 2026-12-17 - v0.1.3

- OD-21, OD-22, OD-23, dan OD-24 untuk buku tamu (slice T1) dipindahkan dari [buku-tamu.md](buku-tamu.md) §6; isinya tidak berubah.

### 2026-12-15 - v0.1.2

- OD-01 diputuskan pemilik: nomor per jalur lembaga (#148); ditegaskan ulang pada hari yang sama.
- OD-05: usulan menautkan ringkasan Perbup 12/2025 (#149).

### 2026-12-15 - v0.1.1

- OD-02, OD-03, OD-04, OD-05, OD-06, OD-08, OD-10, OD-14, OD-15, dan OD-16 diputuskan pemilik produk (#150).

### 2026-12-15 - v0.1.0

- Versi awal.
