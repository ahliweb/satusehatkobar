# Rancangan pengalaman pengguna

## Metadata

- Version: `v0.3.17`
- Last updated: `2026-12-24`
- Changeset: `Aturan layar 19 dan 1: layar hanya menyatakan yang pasti saat itu, dan tombol utamanya langkah berikutnya (REQ-002, REQ-026, #301); belum diuji pengguna. Sebelumnya: Bagian 2: formulir agenda dan ST hanya memuat unit yang akan diterima server (REQ-001, REQ-005, REQ-006, #296); belum diuji pengguna. Sebelumnya: Bagian 2 dan aturan layar 4: detail agenda hanya menawarkan tindakan yang akan diterima server (REQ-002, REQ-005, #294); belum diuji pengguna. Sebelumnya: Aturan layar 14: hasil yang datang kemudian (REQ-027, #290); belum diuji pengguna. Sebelumnya: Bagian 2 dan aturan layar 5: pemegang ST, alasan di atas isinya, dan wizard yang hanya untuk pembuatnya (REQ-013, #287); belum diuji pengguna. Sebelumnya: Bagian 2: isi Beranda (REQ-082, #283); belum diuji pengguna. Sebelumnya: UXT-003 menunjuk skenario peringatan "Lebih lama dari agendanya" (REQ-005, #281). Sebelumnya: Aturan layar 5: alasan yang wajib diketik terbaca lagi (REQ-002, REQ-004, REQ-031, #279). Sebelumnya: Aturan layar 18: teks beberapa baris (REQ-081, #277). Sebelumnya: Aturan layar 17: teks yang ditempel (REQ-081, #276). Sebelumnya: Aturan layar 15 dan 16: tempat papan ketik sesudah sebuah tindakan, dan isian yang belum disimpan (#272). Sebelumnya: UI-10 juga memuat logo kop surat (REQ-080, #251); belum diuji pengguna. Sebelumnya: Aturan layar 13 dan 14: penolakan server sampai ke pengguna, dan hasil sebuah tindakan terlihat tanpa menggulir (#266). Sebelumnya: UI-25: layar daftar bersama sumber dana dan kode rekening (REQ-079, #260); belum diuji pengguna. Sebelumnya: Aturan layar 11 dan 12: letak label, petunjuk, galat, pilihan, dan tombol utama di formulir dan dialog (#265). Sebelumnya: UI-10 juga memuat pangkat dan jabatan pegawai (REQ-078, #249); belum diuji pengguna. Sebelumnya: Foto tamu menjadi bagian UXT-011 dan UXT-012 (keputusan pemilik 2026-12-17, OD-23 bagian foto); tidak ada tugas baru. Sebelumnya: keputusan pemilik 2026-12-17 atas celah rencana uji S1 (isu 152): admin organisasi masuk komposisi peserta, tugas UXT-013 untuk verifikator keuangan, UXT-005 khusus operator dinas, kriteria UXT-003 dipertegas, UXT-006 melewati konfirmasi kata sandi. Uji belum dilakukan.`

Prototipe: buka `design/prototype/index.html` di peramban. Semua datanya sintetis dan tersimpan di memori halaman saja.

## 1. Alur utama

```mermaid
flowchart LR
    A[Agenda dikonfirmasi] --> B[Buat ST]
    B --> C[Pelaksana dan tujuan]
    C --> D[Biaya, bila ada]
    D --> E[Periksa dan ajukan]
    E --> F[Antrean pejabat]
    F -->|kembalikan| B
    F -->|setujui semua| G[Terbit dan bernomor]
    G --> H[Cetak, tanda tangan, unggah]
```

Diagram menunjukkan jalur utama dan satu-satunya jalan kembali, yaitu pengembalian oleh pejabat.

Alur kedua, slice E1:

```mermaid
flowchart LR
    A[Agenda dikonfirmasi] --> B[Pejabat unit menulis<br/>ringkasan untuk warga]
    B --> C[Pilih wilayah:<br/>desa, RW, atau RT]
    C --> D[Kepala desa, RW, RT<br/>membuka jadwal]
    D --> E[Sudah saya terima]
    E --> F[Unit melihat siapa<br/>yang sudah menerima]
```

Diagram menunjukkan bahwa tidak ada langkah bagi mitra selain membaca dan menandai diterima.

## 2. Layar

| ID | Layar | Pertanyaan yang dijawab | Tindakan utama |
| --- | --- | --- | --- |
| UI-01 | Beranda | Apa yang menunggu saya? | Buka yang paling lama menunggu |
| UI-02 | Daftar dan kalender agenda | Kegiatan apa di unit saya? Draf mana yang dikembalikan? | Buat agenda |
| UI-03 | Detail agenda | Sudah boleh dibuatkan ST? Bila dikembalikan atau dibatalkan, mengapa? | Menurut status: Ajukan, Konfirmasi, atau Buat ST |
| UI-04 | Daftar Surat Tugas | Di mana ST saya? | Buat ST |
| UI-05 | Wizard Surat Tugas | Apa yang masih kurang? | Ajukan |
| UI-06 | Detail dan garis waktu | Siapa memegangnya sekarang? Bila dikembalikan atau berakhir, oleh siapa dan mengapa? | Menurut status |
| UI-07 | Antrean dan tinjauan | Layak disetujui? | Setujui |
| UI-08 | Penerbitan dokumen | Nomor dan berkas apa yang keluar? | Terbitkan |
| UI-09 | Pratinjau cetak ([bentuknya](naskah-cetak.md)) | Suratnya benar? | Cetak |
| UI-10 | Unit dan pejabat | Siapa menjabat hari ini? Masa jabatan mana yang diakhiri lebih awal, dan mengapa? Pegawai mana yang pangkatnya belum dicatat? Logo apa yang tercetak pada kop? | Tetapkan pejabat |
| UI-11 | Alur persetujuan | Langkah apa yang berlaku? | Susun versi baru |
| UI-12 | Templat naskah | Bentuk surat yang berlaku? | Susun versi baru |
| UI-13 | Jadwal wilayah | Kegiatan apa yang akan datang ke wilayah saya? | Sudah saya terima |
| UI-14 | Rekap kegiatan | Berapa kegiatan dan di mana? | Ganti periode |
| UI-15 | Akses mitra dan RT RW | Siapa di luar dinas yang punya akses, sampai kapan? | Beri akses |
| UI-16 | Tanda tangan elektronik | Apa tepatnya yang saya tanda tangani? | Tandatangani |
| UI-17 | Antrean SRIKANDI | Naskah mana yang belum tercatat di SRIKANDI? | Catat nomor |
| UI-18 | Jalur naskah dan sambungan | Lembaga mana memakai jalur apa, dan apakah sambungannya hidup? | Susun versi baru |
| UI-19 | Keaslian dokumen | Surat ini asli? | Tidak ada |
| UI-20 | Buku tamu harian | Siapa yang datang hari ini, dan siapa yang masih di dalam? | Catat tamu, Pulang |
| UI-21 | Isian dan rincian kunjungan | Isian apa yang masih kurang? | Simpan catatan tamu |
| UI-22 | Titik buku tamu, QR, dan kata sandi | Bagaimana tamu mengisi di titik ini? | Simpan, Ganti QR, Cetak poster QR |
| UI-23 | Formulir tamu dari QR | Apa yang harus saya isi? | Kirim, Saya sudah pulang |
| UI-24 | Rekap dan cetak buku tamu | Berapa tamu, ke mana, untuk apa? | Cetak buku tamu |
| UI-25 | Sumber dana dan rekening | Kode apa yang boleh dipilih pembuat ST? | Tambah butir |

Beranda (UI-01) memuat langkah persetujuan, agenda usulan yang menunggu konfirmasi pembacanya, ST dan agenda buatannya yang dikembalikan, dan ST yang boleh ia terbitkan (REQ-022, REQ-082). Yang paling lama menunggu berada paling atas, dan hanya tautannya yang menjadi tombol utama. Selama ada bagian yang gagal dimuat atau tidak ditampilkan, Beranda menyebut bagian itu dan tidak berkata bahwa tidak ada yang menunggu.

Layar ST (UI-05, UI-06) dan tinjauannya (UI-07) menyebut pemegangnya di bawah status: pejabat langkah yang terbuka beserta namanya, operator surat sesudah ST disetujui, atau, kepada pembaca lain, pembuatnya selama ST masih draf atau dikembalikan. ST yang dikembalikan, ditolak, dibatalkan, atau dicabut menyebut siapa yang melakukannya, kapan, dan alasannya di tempat yang sama, di atas formulir dan isinya (REQ-013). Hanya pembuatnya yang mendapat wizard, tombol ajukan, dan tombol batal; pembaca lain mendapat isi yang sama tanpa formulir.

Detail agenda (UI-03) hanya menawarkan tindakan yang akan diterima server. Pejabat yang tidak menjabat di unit agenda itu tidak mendapat tombol Konfirmasi, Kembalikan, dan Batalkan, dan membaca bahwa pejabat unit itu yang memutuskannya (REQ-002). Pembaca yang tidak boleh membuat ST untuk unit itu membaca bahwa pegawai unit itu yang membuatnya, di detail agenda dan di formulir ST yang dibuka lewat tautannya (REQ-005). Agenda milik unit yang sudah tidak aktif menyebutnya di kedua tempat itu, juga kepada pegawainya.

Formulir agenda (UI-02, UI-03) dan formulir ST tanpa agenda (UI-05) hanya memuat unit yang boleh dipakai pembuatnya, dan unit satu-satunya sudah terpilih. Akun yang hari ini tidak tercatat bekerja di unit yang aktif membaca sebabnya dan siapa yang mengaturnya, sebagai ganti formulir (REQ-001, REQ-006).

Layar surat sebuah ST (UI-08) menyebut templat yang berlaku dan penanda tangan SPD bersama formulir penerbitannya, jadi hanya kepada yang boleh menerbitkan dan selama suratnya belum terbit. Pratinjau cetak (UI-09) menyebut pelaksana SPD yang akan dicetak, dan daftar surat lain di bawahnya menyebut pelaksana setiap SPD (REQ-026).

Detail agenda, ST, surat, dan pratinjau cetak menyebut daftar induknya di jejak halaman.

## 3. Aturan layar

1. Satu tindakan utama per layar: langkah berikutnya menurut keadaan objeknya dan pembacanya. Bila pembacanya tidak punya langkah berikutnya, tidak ada tombol utama.
2. Status selalu berupa teks dan ikon, tidak hanya warna.
3. Setiap daftar punya empat keadaan: memuat, kosong, tanpa hasil, gagal.
4. Tindakan yang tidak boleh dilakukan menjelaskan alasannya, misalnya "Anda pelaksana ST ini", dan menyebut siapa yang melakukannya bila itu orang lain.
5. Mengembalikan, menolak, membatalkan, mencabut, dan mengakhiri masa jabatan lebih awal selalu meminta alasan. Alasan itu terbaca lagi di layar objek yang ditindak; di layar ST dan agenda, di atas isinya.
6. Ringkasan galat berada di atas formulir dan menautkan ke isiannya.
7. Daftar berubah menjadi kartu pada layar sempit, bukan tabel yang digulir.
8. Waktu ditampilkan dalam WIB dengan bulan ditulis kata.
9. Layar mitra tidak memuat istilah dinas. "Kegiatan", bukan "agenda"; "unit yang dapat dihubungi", bukan "penyelenggara ST".
10. Layar yang membagikan ke luar selalu menyebut siapa yang akan melihatnya, sebelum tombolnya ditekan.
11. Label tepat di atas isiannya; petunjuk dan galatnya tepat di bawah isian itu. Kotak centang dan tombol radio berada di kiri namanya.
12. Di setiap formulir dan dialog hanya tombol kirimnya yang tampil sebagai tombol utama; di dialog tombol itu paling akhir. Lebar dialog paling besar 36 rem.
13. Penolakan server selalu sampai ke pengguna dan menyebut apa yang ditolak: di formulir atau dialog yang mengirimnya, atau di halaman bila dialog itu sudah ditutup. Baris yang ditolak disebut namanya dan ditautkan.
14. Hasil sebuah tindakan terlihat tanpa menggulir, lewat pesannya atau lewat baris yang berubah, dan tidak tertutup bilah atas, kecuali bila pembacanya sudah pindah ke tempat lain (aturan 15). Langkah wizard yang baru selalu mulai dari judulnya. Fokus papan ketik tidak hilang saat sebuah langkah digambar ulang. Hasil yang datang kemudian, misalnya hasil pemeriksaan pindaian, disebut di halaman beserta nomor suratnya, tanpa menggeser halaman atau papan ketik. Halaman yang berhenti menunggu hasil itu mengatakannya.
15. Sesudah sebuah tindakan, papan ketik melanjutkan di tempatnya: di tombol yang sama; bila tombol itu sudah tidak ada, di baris yang ditindak, lalu di judul bagiannya, lalu di pesannya. "Muat lebih banyak" melanjutkan di baris baru yang pertama, dan menghapus pencarian melanjutkan di kotak pencariannya. Halaman bergulir ke tempat itu bila belum terlihat, kecuali ada pesan yang harus terlihat (aturan 14). Pembaca yang sudah menggulir, pindah ke isian lain, atau menekan tombol lain tidak ditarik kembali. Hanya penolakan yang tetap diperlihatkan kepadanya, tanpa memindahkan papan ketiknya.
16. Formulir di halaman tidak dapat diubah selama dikirim, jadi jawabannya datang pada isian yang sama. Dialog boleh ditutup selama dikirim; jawabannya tetap sampai (aturan 13). Isian yang belum disimpan tetap ada saat bagiannya digambar ulang, dan baris daftar tetap ada bila lanjutannya gagal dimuat. Bila orang lain mengubah datanya lebih dulu, layar memuat isi yang baru dan mengatakannya, sehingga simpanan berikutnya dapat diterima.
17. Teks yang ditempel dibersihkan dari karakter tak terlihat di depan penulisnya, dan jumlahnya disebut di bawah isian itu (ALG-013). Membatalkannya dengan papan ketik tetap berfungsi, dan teks biasa masuk apa adanya tanpa pemberitahuan. Karakter tak terlihat yang masuk dengan cara lain ditolak server, dan penolakannya menunjuk isian serta posisinya.
18. Teks beberapa baris (keterangan agenda, uraian tugas, dasar penugasan, dan alasan) tampil dengan baris yang sama seperti saat ditulis, di layar maupun di surat cetak. Kata yang lebih lebar dari layar, misalnya tautan, dipatahkan, sehingga halaman tidak bergeser ke samping.
19. Layar hanya menyatakan yang pasti saat itu. Bagian yang masih dibaca disebut sedang dimuat, bukan gagal. Persiapan sebuah tindakan tampil bersama tindakannya, jadi hanya kepada yang dapat melakukannya saat itu. Langkah yang belum dimulai tidak disebut menunggu keputusan. Angka ditulis seperti orang menulisnya: "2 hari", bukan "2.00 hari". Hasil hitungan atau pemeriksaan hanya tampil selama yang dihitung atau diperiksa belum berubah: baris biaya yang sedang diubah tidak lagi menyebut jumlah lamanya, dan pemeriksaan bentrok yang diulang tidak menampilkan hasil yang lalu.

Komponen dan token mengikuti admin `apps/cms`. Prototipe meniru perilakunya, bukan kodenya.

## 4. Pemeriksaan aksesibilitas prototipe

Sasaran WCAG 2.2 AA. Jalankan ulang dengan `bun run ssk:prototype:check`.

| Pemeriksaan | Hasil 15 Desember 2026 |
| --- | --- |
| axe, semua layar, dua tema, lebar 1280 dan 360 piksel | 192 pemindaian, tanpa pelanggaran |
| Gulir mendatar pada 360 piksel | Tidak ada |
| Kesepuluh tugas di §5 dijalankan skrip | Semua selesai |
| Cetakan ST dan SPD menjadi PDF A4 | ST satu halaman sampai empat pelaksana; SPD dua halaman |
| Akun mitra mencoba tujuh layar internal | Semua dijawab tidak ditemukan |
| Urutan papan ketik dan pembaca layar | **Belum diperiksa** |
| Pegawai dan perangkat wilayah nyata | **Belum diperiksa** |

Pemeriksaan otomatis menemukan dan memperbaiki satu cacat penting: pada ponsel, pemberitahuan menutupi tombol keputusan. Ia tidak menunjukkan apakah pegawai memahami alurnya.

Tabel di atas tentang prototipe. Di produk, aturan 15 diperiksa dengan papan ketik oleh uji peramban `apps/cms/tests/ssk-mock/ssk-focus.e2e.ts` (#272); pembaca layar belum diperiksa.

## 5. Rencana uji usabilitas (UXT)

Bahan moderator untuk UXT-001 sampai UXT-006 dan UXT-013 (naskah, lembar persetujuan, lembar pengamatan, aturan menilai berat temuan) ada di [riset/k02-bahan-uji-usabilitas.md](riset/k02-bahan-uji-usabilitas.md).

| Isian | Nilai |
| --- | --- |
| Peserta | 6 sampai 9 orang: 2 atau 3 pemohon, 1 atau 2 pejabat, 1 keuangan, 1 admin organisasi (misalnya staf kepegawaian atau tata usaha), 1 atau 2 operator |
| Tempat | Satu kantor dinas dan satu puskesmas |
| Perangkat | Laptop kantor dan ponsel peserta |
| Lama | 45 menit per orang |
| Moderator | (ditetapkan pemilik; belum ditetapkan) |
| Catatan | Tanpa nama; peserta ditulis P1, P2, dan seterusnya |

### Tugas

| ID | Tugas | Berhasil bila |
| --- | --- | --- |
| UXT-001 | Buat ST dari agenda untuk 2 orang selama 2 hari, dengan biaya | Terkirim tanpa bantuan |
| UXT-002 | Cari tahu ST Anda sedang di meja siapa | Menyebut jabatannya |
| UXT-003 | Sebagai pejabat, kembalikan ST yang tanggalnya salah, dari ponsel | Pejabat memperhatikan peringatan "Lebih lama dari agendanya", lalu mengembalikan ST dengan alasan yang menyebut tanggal yang salah, dan alasan itu terkirim |
| UXT-004 | Perbaiki ST yang dikembalikan lalu ajukan ulang | Putaran 2 berjalan |
| UXT-005 | Terbitkan ST yang sudah disetujui, cetak, dan unggah pindaiannya. Khusus operator dinas, yang memakai jalur kertas | Status ditandatangani, dan peserta menyatakan bentuknya sama dengan surat resmi |
| UXT-006 | Pejabat cuti 3 hari; tetapkan penggantinya | Plh terdaftar dengan tanggal benar, setelah peserta memasukkan kata sandi sekali lagi |
| UXT-013 | Sebagai verifikator keuangan, periksa biaya ST dan kembalikan bila tidak sesuai | Verifikator menemukan biaya yang tidak sesuai (uang harian enam hari untuk tugas satu hari), mengembalikan ST dengan alasan yang menyebut biaya itu, dan pembuat dapat membaca alasannya |

Tugas berikut untuk slice E1. Pesertanya lain: 2 kepala desa atau lurah, 2 ketua RW atau RT, dan 1 pejabat unit.

| ID | Tugas | Berhasil bila |
| --- | --- | --- |
| UXT-007 | Sebagai pejabat unit, beri tahu dua RT tentang kegiatan minggu depan tanpa menyebut warganya | Jadwal terbit ke dua RT itu saja, dan peserta dapat menyebut siapa lagi yang melihatnya |
| UXT-008 | Sebagai ketua RT, dari ponsel, cari tahu kapan petugas datang dan beri tahu bahwa Anda sudah membacanya | Tanggal disebut benar dan tanda terima tercatat |

Tugas slice E2. Pesertanya satu kepala lembaga dan satu operator.

| ID | Tugas | Berhasil bila |
| --- | --- | --- |
| UXT-009 | Sebagai kepala puskesmas, dari ponsel, tandatangani ST yang menunggu | Ditandatangani, dan peserta dapat menyebut apa yang ia tanda tangani sebelum memasukkan kode |
| UXT-010 | Sebagai operator, catat nomor dari SRIKANDI untuk ST instalasi farmasi | Nomor tercatat pada ST yang benar |

Tugas slice T1, buku tamu. Pesertanya 2 petugas penerima tamu (satu di dinas, satu di puskesmas) dan 3 tamu, sedikitnya satu memakai ponselnya sendiri.

| ID | Tugas | Berhasil bila |
| --- | --- | --- |
| UXT-011 | Sebagai petugas, catat tamu yang datang (termasuk memotretnya) lalu catat waktu pulangnya | Kunjungan tercatat dengan semua kolom buku tamu dan foto, dan berstatus selesai |
| UXT-012 | Sebagai tamu, dari ponsel sendiri, pindai kode QR, masukkan kata sandi dari petugas, isi buku tamu termasuk foto diri, lalu tandai pulang | Tanda terima bernomor tampil dan waktu pulang tercatat tanpa bantuan |

Catatan untuk tugas S1:

- UXT-005 hanya diberikan kepada operator dinas. Peserta puskesmas tidak diberi tugas ini sampai jalur tanda tangan elektronik diuji lewat UXT-009 (slice E2), karena puskesmas tidak memakai jalur kertas.
- UXT-006 dan UXT-013 masing-masing hanya punya satu peserta yang perannya sesuai (admin organisasi dan keuangan). Aturan "4 dari 5" di bawah tidak dapat dihitung untuk keduanya. Keputusan pemilik (dialog pilihan baku, 17 Desember 2026): keduanya lolos bila satu-satunya peserta berhasil tanpa bantuan; bila gagal atau perlu bantuan, dicatat sebagai temuan berat, diperbaiki, lalu diuji ulang dengan peserta lain dari peran yang sama sebelum Gerbang 9.
- UXT-003 menguji peringatan otomatis "Lebih lama dari agendanya" (TST-005-4). Peringatan itu fitur produk dan dipertahankan; yang diuji ialah apakah pejabat memperhatikannya dan menyebut tanggal yang salah dalam alasannya.

### Pertanyaan sebelum tugas

1. Ceritakan ST terakhir yang Anda buat atau setujui, dari awal sampai akhir.
2. Bagian mana yang paling lama?
3. Apa yang pernah salah, dan siapa yang menemukannya?

### Aturan lolos

- Setiap tugas berhasil tanpa bantuan oleh sedikitnya 4 dari 5 peserta yang perannya sesuai.
- Tugas yang hanya punya satu peserta sesuai (UXT-006, UXT-013) lolos bila peserta itu berhasil tanpa bantuan; bila tidak, temuannya berat dan diuji ulang dengan peserta lain dari peran yang sama (keputusan pemilik, 17 Desember 2026).
- Temuan berat (tugas gagal atau hasil salah tanpa disadari) diperbaiki dan diuji ulang sebelum Gerbang 9.
- Hasil dicatat apa adanya di tabel di bawah, termasuk yang gagal.

### Hasil

Belum ada. Tabel diisi setelah uji dengan pegawai.

| Temuan | Tugas | Berat | Peserta | Tindak lanjut |
| --- | --- | --- | --- | --- |
| belum diuji | - | - | - | - |

## Changelog

### 2026-12-24 - v0.3.17

- Bagian 3, aturan 19 yang baru: layar hanya menyatakan yang pasti saat itu (REQ-009, REQ-010, REQ-026, #301).
- Bagian 3, aturan 1: tindakan utamanya adalah langkah berikutnya menurut keadaan objeknya dan pembacanya. Di UI-03 itu Ajukan, Konfirmasi, atau Buat ST (REQ-002, #301).
- Bagian 2: persiapan penerbitan tampil bersama formulirnya, pratinjau cetak menyebut pelaksana setiap SPD, dan jejak halaman menyebut daftar induknya. Pengguna belum mengujinya.

### 2026-12-24 - v0.3.16

- Bagian 2: formulir agenda dan ST hanya memuat unit yang boleh dipakai pembuatnya, dan akun tanpa unit membaca sebabnya sebagai ganti formulir (REQ-001, REQ-006, #296). Pengguna belum mengujinya.
- Bagian 2: agenda milik unit yang sudah tidak aktif menyebutnya di tempat tombol Buat ST (REQ-005, #296).

### 2026-12-24 - v0.3.15

- Bagian 2: detail agenda hanya menawarkan tindakan yang akan diterima server, dan menyebut siapa yang melakukannya bila bukan pembacanya (REQ-002, REQ-005, #294).
- Bagian 3, aturan 4: penjelasannya menyebut siapa yang melakukan tindakan itu bila orang lain.

### 2026-12-24 - v0.3.14

- Aturan layar 14: hasil yang datang kemudian disebut di halaman tanpa menggesernya, dan halaman yang berhenti menunggu mengatakannya (REQ-027, #290). Pengguna belum mengujinya.

### 2026-12-24 - v0.3.13

- Bagian 2: layar ST menjawab pertanyaannya di bagian atas, yaitu siapa yang memegangnya sekarang dan, bila dikembalikan atau berakhir, oleh siapa dan mengapa (REQ-013, #287). Sebelumnya alasannya hanya ada di baris terakhir linimasa. Pengguna belum mengujinya.
- Aturan layar 5: di layar ST dan agenda alasannya berada di atas isinya.

### 2026-12-24 - v0.3.12

- Bagian 2: Beranda memuat semua pekerjaan S1 yang menunggu pembacanya, yang paling lama lebih dulu (REQ-082, #283). Sebelumnya layar aplikasinya hanya membaca langkah persetujuan, sehingga pegawai dan operator surat selalu membaca "Tidak ada yang menunggu Anda." Pengguna belum mengujinya.

### 2026-12-24 - v0.3.11

- Peringatan "Lebih lama dari agendanya" punya skenario di REQ-005 (TST-005-4, #281). Dokumen ini menyebutnya fitur produk, tetapi spesifikasi tidak menuntutnya, sehingga aplikasinya tidak memilikinya.

### 2026-12-24 - v0.3.10

- Aturan layar 5: alasan yang wajib diketik terbaca lagi di layar objeknya (REQ-002, REQ-004, REQ-031, #279). Alasan mengembalikan dan membatalkan agenda tampil di prototipe, tetapi tidak dimuat kontrak API, sehingga layar aplikasinya tidak menampilkannya. Alasan mengakhiri masa jabatan tidak tampil di keduanya. Pengguna belum mengujinya.
- Aturan layar 18: kata yang lebih lebar dari layar dipatahkan (NFR-05, #279). Tautan panjang di keterangan agenda atau uraian tugas menggeser halaman ponsel ke samping.

### 2026-12-24 - v0.3.9

- Aturan layar 18: teks beberapa baris tampil seperti saat ditulis (REQ-081, #277). Surat cetak sudah begitu; layar baca menyatukannya menjadi satu baris.

### 2026-12-24 - v0.3.8

- Aturan layar 17: teks yang ditempel dibersihkan dari karakter tak terlihat, dengan jumlahnya disebut (REQ-081, #276). Prototipe belum memuatnya, dan pengguna belum mengujinya.

### 2026-12-23 - v0.3.7

- Aturan layar 15 dan 16 (#272): papan ketik melanjutkan di tempat tindakannya, dan formulir di halaman tidak berubah selama dikirim. Aturan 14 menyebut pengecualiannya: pembaca yang sudah pindah. Dasarnya pengukuran: 13 dari 18 tindakan yang dicoba dengan papan ketik membuang fokus ke badan halaman.

### 2026-12-23 - v0.3.6

- UI-10: layar Unit dan pejabat juga memuat logo daerah dan logo UPTD untuk kop surat (REQ-080, #251). Prototipe hanya menandai tempat logonya pada cetakan; bagian ini belum diuji pengguna.

### 2026-12-23 - v0.3.5

- Aturan layar 13 dan 14 (#266): penolakan server sampai ke pengguna juga sesudah dialognya ditutup, dan hasil sebuah tindakan terlihat tanpa menggulir. Dasarnya pengukuran: pesan penolakan pengajuan ST tampil 858 px di atas layar pada 1280 px dan 2.241 px pada 360 px.

### 2026-12-23 - v0.3.4

- UI-25 baru: daftar bersama sumber dana dan kode rekening, diisi admin lembaga dinas (REQ-079, #260). Layar ini tidak ada di prototipe dan belum diuji pengguna.

### 2026-12-23 - v0.3.3

- Aturan layar 11 dan 12: letak label, petunjuk, galat, dan pilihan; satu tombol utama per formulir dan dialog, dan letaknya di dialog; lebar dialog (#265). Prototipe sudah memakai susunan ini; layar aplikasinya disamakan.

### 2026-12-22 - v0.3.2

- UI-10: layar Unit dan pejabat juga memuat pangkat, jabatan, dan tingkat biaya pegawai (REQ-078, #249). Bagian itu tidak ada di prototipe dan belum diuji pengguna.

### 2026-12-17 - v0.3.1

- UXT-011 dan UXT-012 mencakup foto tamu: petugas memotret tamu di meja, tamu QR memotret dirinya. Tidak ada tugas baru dan tidak ada layar baru; foto ada di UI-21 dan UI-23. Uji belum dilakukan.

### 2026-12-17 - v0.3.0

- Keputusan pemilik atas lima celah rencana uji S1 (isu 152): admin organisasi masuk komposisi peserta (6 sampai 9 orang); tugas baru UXT-013 untuk verifikator keuangan (UXT-011 dan UXT-012 sudah dipakai buku tamu); UXT-005 khusus operator dinas; kriteria berhasil UXT-003 dipertegas; UXT-006 meminta kata sandi sekali lagi sesuai SOP-002 langkah 4.
- Aturan lolos untuk tugas yang hanya punya satu peserta sesuai: lolos bila peserta itu berhasil tanpa bantuan, dan bila tidak, temuan berat yang diuji ulang dengan peserta lain (keputusan pemilik, 17 Desember 2026).

### 2026-12-16 - v0.2.0

- Layar UI-20 sampai UI-24 serta tugas UXT-011 dan UXT-012 untuk buku tamu.

### 2026-12-16 - v0.1.1

- Menautkan bahan uji K/02 di bagian 5.

### 2026-12-15 - v0.1.0

- Versi awal.
