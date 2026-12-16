# K/02: Bahan uji usabilitas prototipe

## Metadata

- Version: `v0.2.0`
- Last updated: `2026-12-17`
- Changeset: `Menerapkan keputusan pemilik 2026-12-17 atas celah rencana uji (isu 152): tugas UXT-013 untuk keuangan (skenario, kartu, lembar pengamatan), admin organisasi di komposisi peserta, UXT-005 khusus operator dinas, kriteria UXT-003 dipertegas, UXT-006 dengan kata sandi ulang; bagian 8 diberi keputusan. Uji belum dilakukan.`

Dokumen ini bahan untuk moderator. Isinya bukan hasil uji. Tabel Hasil di [ux.md](../ux.md) bagian 5 tetap kosong sampai uji dengan pegawai selesai, dan agen tidak mengisinya.

**Cakupan.** Hanya tugas UXT-001 sampai UXT-006 dan UXT-013, yaitu slice S1. UXT-013 ditambahkan pada 2026-12-17 untuk peran keuangan (UXT-011 dan UXT-012 sudah dipakai buku tamu). Tugas UXT-007 sampai UXT-010 untuk peserta lain dan di luar bahan ini. Rencana, peran peserta, dan aturan lolos ada di [ux.md](../ux.md) bagian 5; dokumen ini tidak mengubahnya.

**Pertanyaan riset.** Apakah pegawai dinas dan puskesmas dapat menyelesaikan UXT-001 sampai UXT-006 dan UXT-013 tanpa bantuan, dengan sedikitnya 4 dari 5 peserta yang perannya sesuai berhasil pada tiap tugas?

## 1. Daftar persiapan

**Ditetapkan pemilik sebelum sesi**

- Moderator: (ditetapkan pemilik; belum ditetapkan)
- Tanggal dan tempat sesi: (ditetapkan pemilik; belum ditetapkan)
- Peserta, 6 sampai 9 orang (termasuk satu admin organisasi, misalnya staf kepegawaian atau tata usaha), menurut komposisi di [ux.md](../ux.md) bagian 5. Pemetaan P1, P2, dan seterusnya ke orang disimpan moderator di luar repo.

**Bahan**

- Prototipe: `design/prototype/index.html`. Berkasnya satu halaman, tanpa server dan tanpa jaringan. Salin berkas itu ke laptop dan ke ponsel yang dipakai, lalu buka di peramban. Buka dulu sebelum sesi; jangan mengunduh dari jaringan peserta.
- Perangkat: laptop kantor untuk UXT-001, UXT-002, UXT-004, UXT-005, UXT-006, dan UXT-013. Ponsel peserta untuk UXT-003, karena ux.md menetapkan tugas itu dikerjakan dari ponsel.
- Data: seluruhnya sintetis ("Pegawai Contoh 01", nomor berawalan 99, nomor dokumen berawalan CONTOH). Jangan memakai data nyata.
- Satu berkas PDF kecil untuk UXT-005, sebagai pindaian contoh. Boleh memakai `design/prototype/samples/duty-and-travel-letters.pdf`. Letakkan di folder yang mudah dibuka.
- Contoh surat resmi di unit peserta (atau fotonya, tanpa data nyata terlihat) untuk pembanding di UXT-005. Bila tidak ada, minta peserta menjelaskan dari ingatan dan catat sebagai laporan peserta.
- Kartu isian per tugas (satu kertas tiap tugas) untuk nilai yang tidak boleh ditebak peserta. Isinya dalam bagian 3.
- Lembar persetujuan (bagian 4), lembar pengamatan (bagian 5), alat tulis, penunjuk waktu.
- Tanpa perekaman bila tidak ada persetujuan tertulis. Bila direkam, rekaman tidak masuk repo dan tidak berisi data nyata.

**Peran dan keadaan awal prototipe**

Prototipe memakai pilihan "Lihat sebagai" di bagian atas untuk mengganti peran. Moderator yang memilihnya sebelum tugas, bukan peserta. Minta peserta tidak mengubahnya. Tekan "Ulangi dari awal" sebelum tiap peserta dan sebelum tiap tugas, supaya data kembali ke keadaan awal.

| Tugas   | Peran di prototipe       | Halaman awal |
| ------- | ------------------------ | ------------ |
| UXT-001 | Pegawai pemohon          | Beranda      |
| UXT-002 | Pegawai pemohon          | Beranda      |
| UXT-003 | Kepala bidang, di ponsel | Beranda      |
| UXT-004 | Pegawai pemohon          | Beranda      |
| UXT-005 | Operator surat           | Beranda      |
| UXT-006 | Admin organisasi         | Beranda      |
| UXT-013 | Verifikator keuangan     | Beranda      |

Pilih peran yang sama dengan pekerjaan peserta sehari-hari bila ada. Contoh: pejabat memegang UXT-003; operator surat dinas memegang UXT-005; pemohon memegang UXT-001, UXT-002, UXT-004; admin organisasi memegang UXT-006; keuangan memegang UXT-013.

**UXT-005 khusus operator dinas**, yang memakai jalur kertas. Peserta puskesmas tidak diberi tugas ini (tulis "tidak diberikan") sampai jalur tanda tangan elektronik diuji lewat UXT-009 (slice E2). Catat peran yang dipakai di lembar pengamatan.

## 2. Naskah moderator

Bacakan dengan kata sendiri bila perlu, tetapi isinya tetap. Jangan menyebut nama tombol atau menu. Jangan memberi petunjuk ke mana harus mengklik.

### 2.1 Pembuka

"Terima kasih sudah datang. Saya [moderator]. Kita akan mencoba sebuah rancangan aplikasi untuk membuat dan menyetujui Surat Tugas. Yang kita uji adalah rancangannya, bukan Anda. Tidak ada jawaban benar atau salah. Bila ada yang membingungkan, itu masukan berharga bagi kami.

Sesinya sekitar 45 menit. Data di aplikasi ini contoh semua; tidak ada yang tersimpan atau terkirim."

### 2.2 Persetujuan lisan

Bacakan, lalu minta tanda tangan di lembar persetujuan (bagian 4).

"Sebelum mulai, saya jelaskan beberapa hal.

- Ikut sesi ini sukarela. Anda boleh berhenti kapan saja tanpa alasan dan tanpa akibat apa pun.
- Atasan Anda tidak mengamati dan tidak akan menerima catatan yang menyebut nama Anda.
- Saya mencatat apa yang Anda kerjakan. Nama Anda tidak ditulis; Anda akan disebut dengan kode saja.
- Perekaman layar atau suara hanya bila Anda setuju secara tertulis. Rekaman tidak disimpan di repo.
  Apakah Anda bersedia? Ada pertanyaan?"

### 2.3 Ajakan berpikir keras

"Sambil mengerjakan, tolong ucapkan apa yang Anda lihat, pikirkan, dan bingungkan, termasuk bila Anda ragu atau salah klik. Saya tidak akan menjawab apakah itu benar. Bila Anda tanya 'apakah ini benar?', saya akan bilang 'menurut Anda bagaimana?' Itu bukan karena saya enggan, tetapi karena saya perlu tahu apa yang Anda harapkan."

### 2.4 Tiga pertanyaan pembuka

Dari [ux.md](../ux.md) bagian 5. Tanyakan sebelum tugas pertama. Catat jawaban singkat di lembar pengamatan, tanpa nama dan tanpa nomor surat nyata.

1. Ceritakan ST terakhir yang Anda buat atau setujui, dari awal sampai akhir.
2. Bagian mana yang paling lama?
3. Apa yang pernah salah, dan siapa yang menemukannya?

### 2.5 Skenario tiap tugas

Bacakan satu tugas, serahkan kartu isiannya, lalu diam. Mulai penunjuk waktu saat peserta mulai bekerja. Hentikan saat peserta menyatakan selesai, saat berhasil menurut kriteria, atau saat jelas macet. Bila peserta macet lebih dari 3 menit, tanyakan "apa yang Anda coba sekarang?" Bila masih macet, catat "gagal" dan lanjutkan ke tugas berikut; bantuan dari moderator dicatat sebagai "dengan bantuan" hanya bila peserta meminta atau moderator terpaksa memberi petunjuk.

**UXT-001: membuat ST dari agenda, dua orang, dua hari, dengan biaya** (laptop; pemohon)

"Bidang Anda punya kegiatan pelatihan kader posyandu yang sudah disepakati, dua hari. Anda dan satu rekan akan berangkat. Buatlah surat tugasnya sampai siap Anda serahkan ke atasan Anda untuk disetujui. Kegiatan ini ada biayanya: Rp 350.000. Rekan Anda tertera di kartu."

Berhasil bila: terkirim tanpa bantuan.

**UXT-002: mencari tahu ST ada di mana** (laptop; pemohon)

"Seminggu lalu Anda menyerahkan surat tugas untuk supervisi imunisasi, dan sampai hari ini belum ada kabar. Cari tahu, surat itu sekarang berada di meja siapa."

Berhasil bila: peserta menyebut jabatan yang memegangnya.

**UXT-003: mengoreksi ST yang tanggalnya salah** (ponsel; pejabat)

"Anda kepala bidang dan sedang di luar kantor, hanya membawa ponsel. Ada surat tugas yang menunggu persetujuan Anda. Anda memeriksanya dan menemukan bahwa tanggal pelaksanaannya tidak cocok dengan kegiatannya. Surat itu tidak boleh lolos, dan pembuatnya harus tahu apa yang perlu diperbaiki. Lakukan sampai pembuatnya menerima pesan Anda."

Berhasil bila: pejabat memperhatikan peringatan "Lebih lama dari agendanya", lalu mengembalikan ST dengan alasan yang menyebut tanggal yang salah, dan alasan itu terkirim. Peringatan itu fitur produk dan sengaja dipertahankan, jadi moderator mencatat apakah peserta menyebut peringatan itu dan apakah alasannya memuat tanggal yang salah, bukan hanya "diperbaiki".

**UXT-004: memperbaiki ST yang kembali, lalu mengajukan ulang** (laptop; pemohon)

"Surat tugas Anda tentang verifikasi data kunjungan rumah dibalas atasan Anda: ada yang perlu diperbaiki. Cari tahu apa kekurangannya, perbaiki, lalu ajukan lagi supaya atasan Anda dapat memeriksanya."

Berhasil bila: putaran kedua berjalan.

**UXT-005: menerbitkan ST yang sudah disetujui, mencetak, dan mengunggah pindaiannya** (laptop; operator dinas)

"Surat tugas tentang pendampingan posyandu sudah disetujui semua pejabat. Tugas Anda memberinya nomor resmi, mencetaknya, dan setelah ditandatangani basah dan dipindai, menyimpan hasil pindaiannya di aplikasi. Pindaian ada di berkas yang ditunjukkan kartu. Lakukan semuanya sampai surat itu dianggap selesai. Lihat hasil cetaknya, lalu katakan apakah bentuknya sama dengan surat resmi yang biasa Anda pakai."

Berhasil bila: status ditandatangani, dan peserta menyatakan bentuknya sama dengan surat resmi.

**UXT-006: menetapkan pengganti pejabat yang cuti** (laptop; admin organisasi)

"Kepala Bidang Contoh A cuti selama tiga hari, mulai hari ini. Surat perintah dari pimpinan sudah Anda terima, nomornya ada di kartu. Pegawai yang ditunjuk menggantikan sudah ditentukan di kartu. Pastikan sepanjang cuti itu persetujuan atas nama bidang tersebut dapat diputuskan oleh penggantinya."

Berhasil bila: pengganti terdaftar dengan tanggal yang benar, setelah peserta memasukkan kata sandi sekali lagi (SOP-002 langkah 4). Peserta tidak diberi tahu kata sandinya; prototipe menerima isian apa saja.

**UXT-013: memeriksa biaya ST sebagai verifikator keuangan** (laptop; keuangan)

"Anda verifikator keuangan. Ada surat tugas yang menunggu pemeriksaan biaya oleh Anda, tentang pendataan sarana posyandu. Periksa biayanya. Bila ada yang tidak sesuai dengan tugasnya, surat itu tidak boleh lanjut, dan pembuatnya harus tahu apa yang perlu diperbaiki. Lakukan sampai pembuatnya dapat membaca pesan Anda."

Berhasil bila: verifikator menemukan biaya yang tidak sesuai (uang harian enam hari untuk tugas satu hari), mengembalikan ST dengan alasan yang menyebut biaya itu, dan pembuat dapat membaca alasannya. Moderator tidak menunjuk bagian mana yang keliru. Peserta yang menyetujui tanpa menemukannya dicatat sebagai hasil salah tanpa disadari.

### 2.6 Penutup

"Terima kasih. Sebelum selesai: bagian mana yang paling membingungkan? Bagian mana yang paling Anda sukai? Bila Anda memakai ini sehari-hari, apa yang Anda khawatirkan? Anda boleh meminta catatan tentang Anda dihapus sampai akhir hari ini. Tidak ada yang tersimpan atas nama Anda."

Setelah peserta pergi, tuliskan kesan moderator di lembar pengamatan selagi segar.

## 3. Kartu isian per tugas

Satu kertas per tugas. Nilai di bawah harus sama dengan data awal prototipe. Bila prototipe diubah di isu 152, periksa ulang kartu sebelum sesi berikut.

| Tugas   | Isi kartu                                                                                                                                                                                                                   |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UXT-001 | Rekan: Pegawai Contoh 03. Biaya: Rp 350.000. Agenda: pelatihan kader posyandu                                                                                                                                               |
| UXT-002 | Surat: supervisi imunisasi di Puskesmas Contoh 1                                                                                                                                                                            |
| UXT-003 | Surat: surveilans lapangan di kecamatan                                                                                                                                                                                     |
| UXT-004 | Surat: verifikasi data kunjungan rumah                                                                                                                                                                                      |
| UXT-005 | Surat: pendampingan posyandu terpadu. Berkas pindaian: PDF contoh dari moderator                                                                                                                                            |
| UXT-006 | Jabatan: Kepala Bidang Contoh A. Pengganti: Kepala Bidang Contoh B. Nomor surat perintah: CONTOH-SPT-07. Cuti: 1 sampai 3 Februari 2027 (3 hari). Kata sandi untuk konfirmasi: ketik apa saja, prototipe tidak memeriksanya |
| UXT-013 | Surat: pendataan sarana posyandu (ST-5MWQD), tugas satu hari pada 26 Februari 2027. Catatan moderator, tidak diberikan ke peserta: biaya yang keliru ialah uang harian 6 hari; ongkos transportasi Rp 150.000 wajar         |

Catatan pencocokan dengan prototipe: tanggal "hari ini" di prototipe adalah 1 Februari 2027, sehingga cuti 3 hari berakhir 3 Februari 2027. Jangan ganti kartu dengan data nyata.

## 4. Lembar persetujuan peserta

Satu lembar per peserta. Lembar terisi disimpan moderator di luar repo. Di repo hanya tercatat bentuk dan tanggal, tanpa nama.

**Yang perlu Anda ketahui**

1. Yang diuji adalah rancangan aplikasi, bukan Anda.
2. Ikut bersifat sukarela. Anda boleh menolak, dan boleh berhenti kapan saja tanpa alasan dan tanpa akibat.
3. Atasan Anda tidak mengamati sesi dan tidak menerima catatan yang menyebut nama Anda.
4. Anda disebut dengan kode (P1, P2, dan seterusnya). Nama, jabatan rinci, dan kontak Anda tidak ditulis di repo.
5. Semua data di prototipe adalah contoh. Jangan memasukkan data nyata.
6. Perekaman layar atau suara hanya bila Anda setuju di bawah ini. Rekaman tidak disimpan di repo.

| Isian                                            | Nilai      |
| ------------------------------------------------ | ---------- |
| Saya sudah membaca dan memahami butir 1 sampai 6 | ya / tidak |
| Saya bersedia ikut sesi                          | ya / tidak |
| Saya setuju layar saya direkam                   | ya / tidak |
| Saya setuju suara saya direkam                   | ya / tidak |
| Kode peserta                                     | P...       |
| Tanggal                                          | ...        |
| Tanda tangan                                     | ...        |

## 5. Lembar pengamatan per peserta

Satu lembar per peserta. Di repo hanya agregat yang masuk. Lembar asli di luar repo.

**Identitas lembar**

| Isian                                                       | Nilai                 |
| ----------------------------------------------------------- | --------------------- |
| Kode peserta                                                | P...                  |
| Peran peserta (pemohon, pejabat, keuangan, operator, admin) | ...                   |
| Lokasi (dinas atau puskesmas)                               | ...                   |
| Perangkat                                                   | laptop / ponsel       |
| Persetujuan rekaman                                         | tidak / layar / suara |

**Jawaban tiga pertanyaan pembuka** (tanpa nama dan tanpa nomor surat nyata)

| Pertanyaan                            | Catatan singkat |
| ------------------------------------- | --------------- |
| 1. ST terakhir dari awal sampai akhir | ...             |
| 2. Bagian yang paling lama            | ...             |
| 3. Yang pernah salah dan penemunya    | ...             |

**Hasil tiap tugas**

Hasil: **T** tanpa bantuan, **B** dengan bantuan, **G** gagal. Tulis "T" hanya bila peserta mencapai kriteria berhasil tanpa petunjuk moderator. Tugas yang tidak sesuai peran peserta ditulis "tidak diberikan".

| Tugas   | Hasil                       | Waktu     | Hal yang diucapkan atau dilakukan |
| ------- | --------------------------- | --------- | --------------------------------- |
| UXT-001 | T / B / G / tidak diberikan | ... menit | ...                               |
| UXT-002 | T / B / G / tidak diberikan | ... menit | ...                               |
| UXT-003 | T / B / G / tidak diberikan | ... menit | ...                               |
| UXT-004 | T / B / G / tidak diberikan | ... menit | ...                               |
| UXT-005 | T / B / G / tidak diberikan | ... menit | ...                               |
| UXT-006 | T / B / G / tidak diberikan | ... menit | ...                               |
| UXT-013 | T / B / G / tidak diberikan | ... menit | ...                               |

Di bawah tabel, tuliskan untuk tiap tugas yang B atau G: di layar mana peserta macet, apa yang ia kira akan terjadi, dan apa yang terjadi. Bedakan yang **diamati langsung** dari yang **dilaporkan peserta**.

**Hasil salah tanpa disadari**

Untuk tiap tugas yang dinyatakan selesai oleh peserta, periksa sendiri hasilnya dengan kriteria "Berhasil bila". Isi:

| Tugas   | Peserta menyatakan selesai | Hasil sebenarnya benar |
| ------- | -------------------------- | ---------------------- |
| UXT-... | ya / tidak                 | ya / tidak             |

**Kesan moderator setelah sesi:** ...

## 6. Aturan menilai berat temuan

Aturan ini turunan dari "temuan berat" di [ux.md](../ux.md) bagian 5: tugas gagal, atau hasil salah tanpa disadari. Moderator menilai berat sesudah sesi, dari lembar pengamatan, bukan selama sesi.

| Berat  | Syarat                                                                                                                                                                                 |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Berat  | Peserta gagal pada tugas (hasil G), atau peserta menyatakan selesai tetapi hasilnya salah dan ia tidak menyadarinya                                                                    |
| Sedang | Peserta berhasil hanya dengan bantuan (hasil B), atau hasilnya salah tetapi disadari dan diperbaiki sendiri, atau waktunya lebih dari dua kali waktu tugas yang sama pada peserta lain |
| Ringan | Peserta berhasil tanpa bantuan tetapi ragu, salah klik yang segera diperbaiki, atau mengucapkan kebingungan yang tidak menghambat hasil                                                |

**Aturan tambahan**

- Satu temuan ditulis satu kali walaupun dialami banyak peserta. Daftar semua peserta yang mengalaminya.
- Bila peserta berbeda mengalami hal yang sama dengan berat berbeda, pakai yang tertinggi.
- Temuan berat pada satu peserta saja tetap berat. Ia diperbaiki dan diuji ulang sebelum Gerbang 9, menurut aturan lolos di ux.md.
- Aturan lolos tidak diubah di sini. Tiap tugas berhasil tanpa bantuan oleh sedikitnya 4 dari 5 peserta yang perannya sesuai. Hitung hanya peserta yang perannya sesuai dengan tugas. UXT-006 dan UXT-013 masing-masing hanya punya satu peserta sesuai, sehingga aturan itu tidak dapat dihitung untuknya. Untuk keduanya berlaku keputusan pemilik 17 Desember 2026: lolos bila satu-satunya peserta berhasil tanpa bantuan; bila gagal atau perlu bantuan, temuan itu berat, diperbaiki, lalu diuji ulang dengan peserta lain dari peran yang sama sebelum Gerbang 9.
- Moderator tidak menurunkan berat karena "peserta itu memang kurang lancar". Yang dinilai rancangannya.
- Temuan yang bukan soal rancangan (misalnya prototipe yang salah data) dicatat terpisah sebagai cacat prototipe.

## 7. Memindahkan hasil ke tabel Hasil

Setelah semua sesi selesai:

1. Kumpulkan semua temuan dari lembar pengamatan, satu baris per temuan (bagian 6).
2. Ganti baris "belum diuji" di tabel Hasil [ux.md](../ux.md) bagian 5 dengan baris temuan. Kolomnya: Temuan, Tugas, Berat, Peserta, Tindak lanjut.
   - **Temuan**: kalimat pendek tentang apa yang terjadi, tanpa nama dan tanpa data nyata.
   - **Tugas**: ID UXT-nnn.
   - **Berat**: berat, sedang, atau ringan, menurut bagian 6.
   - **Peserta**: kode P1, P2, dan seterusnya; boleh dengan jumlah, mis. "P1, P3 (2 dari 5 pemohon)".
   - **Tindak lanjut**: perbaikan yang diusulkan atau "dicatat untuk isu 152".
3. Tambahkan juga tabel hitungan di bawah tabel Hasil: untuk tiap tugas, jumlah peserta yang perannya sesuai dan jumlah yang berhasil tanpa bantuan, agar aturan lolos dapat diperiksa.

   | Tugas   | Peserta sesuai peran | Berhasil tanpa bantuan | Lolos (4 dari 5) |
   | ------- | -------------------- | ---------------------- | ---------------- |
   | UXT-001 | ...                  | ...                    | ya / tidak       |

4. Tandai kekuatan bukti tiap temuan: **diamati langsung** atau **dilaporkan peserta**.
5. Tidak ada nama, jabatan rinci, kontak, atau rekaman di repo. Lembar asli dan pemetaan P ke orang tetap di luar repo.
6. Bukti uji untuk isu 147: tanggal sesi, jumlah dan peran peserta, dan catatan moderator (di luar repo). Isu tidak ditutup tanpa bukti ini.

## 8. Celah prototipe

Hasil memeriksa apakah tiap tugas dapat diselesaikan di prototipe sekarang. Pemeriksaan membaca kode dan data prototipe dan skrip pemeriksa [`tools/ssk/check-prototype.mjs`](../../../tools/ssk/check-prototype.mjs); belum ada yang diuji dengan pegawai. Tabel di bawah mencatat keadaan pada 2026-12-16 dan tidak dihapus. Keputusan pemilik atas celahnya (2026-12-17) ada di tabel setelahnya.

**Kesimpulan:** keenam tugas dapat diselesaikan sampai kriteria berhasil di prototipe. Skrip pemeriksa menjalankan tugas yang sama dan melaporkan semuanya selesai (ux.md bagian 4). Yang berikut adalah celah dalam rencana atau keadaan yang perlu moderator ketahui, bukan tugas yang mustahil.

| Tugas                  | Celah                                                                                                                                                                                                                                        | Bukti                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Semua                  | Prototipe satu berkas dan tidak di-host. Untuk ponsel, berkasnya harus disalin ke ponsel peserta atau moderator                                                                                                                              | `design/prototype/index.html` (satu tag skrip) dan `design/prototype/README.md`                    |
| Semua                  | Peran diganti lewat pilihan "Lihat sebagai" yang terlihat peserta. Daftarnya menampilkan semua peran dan dapat membingungkan                                                                                                                 | `design/prototype/src/app.js` (PERSONAS dan baris "Lihat sebagai")                                 |
| UXT-003                | Prototipe menampilkan peringatan "Lebih lama dari agendanya" pada ST itu. Peserta dapat berhasil dengan membaca peringatan, bukan dengan memeriksa tanggal. Hasilnya menguji keterbacaan peringatan, bukan kemampuan menemukan tanggal salah | `design/prototype/src/app.js` baris 305 dan 350; data ST-2M9XA di `design/prototype/src/data.js`   |
| UXT-005                | "Cetak" di prototipe hanyalah pratinjau cetak di peramban. Kriteria "bentuk sama dengan surat resmi" memerlukan contoh surat resmi pembanding dan bahan PDF pindaian dari moderator                                                          | `design/prototype/src/app.js` (rute cetak); `design/prototype/samples/duty-and-travel-letters.pdf` |
| UXT-005                | Keadaan awal ST yang siap terbit hanya ada untuk dinas (jalur kertas). Pegawai puskesmas memakai jalur tanda tangan elektronik, sehingga peserta puskesmas tidak mengalami tugas ini sebagaimana ditulis                                     | `design/prototype/src/data.js` (daftar `modes`: PK `ssk_sign`, DIN `paper`; ST-4BTZN)              |
| UXT-006                | Tugas ini hanya dapat dikerjakan oleh peran admin organisasi. Peran itu tidak ada di komposisi peserta (pemohon, pejabat, keuangan, operator)                                                                                                | `docs/ssk/ux.md` bagian 5; `design/prototype/src/app.js` (peran admin pada layar tetapkan pejabat) |
| UXT-006                | Formulir meminta nomor keputusan dan memakai istilah Plh, Plt, dan Definitif. Peserta tidak punya nomor keputusan tanpa kartu isian. SOP-002 langkah 4 meminta kata sandi sekali lagi, sedangkan prototipe tidak memintanya                  | `design/prototype/src/app.js` baris 491 sampai 494; `docs/ssk/proses-dan-sop.md` bagian SOP-002    |
| UXT-001 sampai UXT-006 | Tidak ada tugas untuk peran keuangan. Satu peserta keuangan yang diminta ux.md hanya akan mengalami tugas pemeriksa jika tugas ditambah, atau dikerjakan sebagai pengamat                                                                    | `docs/ssk/ux.md` bagian 5 (tabel Tugas); `design/prototype/src/data.js` (pemegang keuangan)        |

Celah di atas bukan temuan uji. Bahan ini hanya memastikan moderator tidak terkejut.

**Keputusan pemilik, 2026-12-17 (isu 152).** Pemilik memutuskan lewat dialog pilihan baku. Semua perubahan di bawah sudah ada di prototipe, [ux.md](../ux.md), dan bahan ini.

| Celah (baris di atas)                                                            | Keputusan                                                                                            | Perubahan yang dibuat                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UXT-006, peran admin tidak ada di komposisi peserta                              | Tambah satu admin organisasi ke peserta                                                              | ux.md bagian 5: komposisi menjadi 6 sampai 9 orang. Bahan ini: persiapan dan peran peserta. Prototipe dan hak akses tidak berubah                                                                                                                               |
| Tidak ada tugas untuk peran keuangan                                             | Tugas baru UXT-013 (bukan UXT-011, yang sudah dipakai buku tamu)                                     | Tugas di ux.md; skenario, kartu, dan baris lembar pengamatan di bahan ini; ST contoh ST-5MWQD di data.js; langkah UXT-013 di check-prototype.mjs                                                                                                                |
| UXT-005, peserta puskesmas tidak mengalami jalur kertas                          | UXT-005 khusus operator dinas; puskesmas tidak diberi tugas ini sampai jalur TTE diuji lewat UXT-009 | ux.md dan bahan ini. Prototipe tidak berubah                                                                                                                                                                                                                    |
| UXT-003, peringatan membuat tugas menguji keterbacaan peringatan                 | Peringatan dipertahankan karena fitur produk; kriteria berhasil dipertegas                           | ux.md dan bahan ini (bagian 2.5). Prototipe tidak berubah                                                                                                                                                                                                       |
| UXT-006, SOP-002 langkah 4 meminta kata sandi sekali lagi tetapi prototipe tidak | Prototipe meminta konfirmasi ulang saat menetapkan pejabat                                           | Dialog kata sandi simulasi di layar Tetapkan pejabat (app.js, rules.js), langkah UXT-006 di check-prototype.mjs; kartu UXT-006 memuat catatan kata sandi. Spesifikasi sudah mewajibkannya: `ssk.office_holders.assign` bertanda `step_up` di `spec/access.yaml` |

Dua celah pertama tabel di atas ("Semua") tidak disebut dalam keputusan ini dan tetap berlaku sebagai catatan untuk moderator.

## Changelog

### 2026-12-17 - v0.2.0

- Keputusan pemilik atas kelima celah (isu 152): tugas UXT-013 untuk keuangan, admin organisasi di komposisi peserta, UXT-005 khusus operator dinas, kriteria UXT-003 dipertegas, UXT-006 dengan kata sandi ulang. Bagian 8 diberi keputusan tanpa menghapus baris.
- Aturan lolos untuk UXT-006 dan UXT-013 (satu peserta sesuai): satu dari satu tanpa bantuan, dengan uji ulang bila gagal (keputusan pemilik, 17 Desember 2026).

### 2026-12-16 - v0.1.0

- Versi awal. Bahan uji untuk isu 147, tugas UXT-001 sampai UXT-006; belum ada hasil uji.
