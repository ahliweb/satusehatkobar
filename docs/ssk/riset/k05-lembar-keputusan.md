# K/05: lembar keputusan OD-02 sampai OD-16

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Lembar keputusan untuk sepuluh OD yang menahan Gerbang 9 (#150, langkah 1 dan 2).`

Lembar ini bahan untuk [#150](https://github.com/ahliweb/satusehatkobar/issues/150). **Tidak ada keputusan yang diambil di sini.** Keputusan dicatat di [keputusan-terbuka.md](../keputusan-terbuka.md) hanya setelah pemilik atau dinas memilih secara eksplisit. Penyusunnya bukan penasihat hukum; pasal yang dikutip berasal dari [regulasi-dan-standar.md](../regulasi-dan-standar.md) dan [naskah-cetak.md](../naskah-cetak.md), dan tidak dibaca ulang untuk lembar ini.

Setiap lembar memuat: pertanyaan, pilihan, akibat pada spesifikasi, rekomendasi, dan siapa yang tepat memutuskan. "Pemilik" berarti pemilik produk SSK. "Dinas" berarti pejabat Dinas Kesehatan yang berwenang atas hal itu.

## Ringkasan

| Kelompok           | OD    | Rekomendasi                                                                                | Pemutus yang tepat                    | Dapat diputuskan sekarang?       |
| ------------------ | ----- | ------------------------------------------------------------------------------------------ | ------------------------------------- | -------------------------------- |
| Organisasi         | OD-02 | Terima alur usulan untuk dinas, puskesmas, dan rumah sakit; tahan farmasi dan laboratorium | Dinas (sekretaris dinas)              | Sebagian; dua UPTD menunggu #154 |
| Organisasi         | OD-06 | Kepala UPTD yang bertugas disetujui kepala dinas; ST kepala dinas di luar SSK              | Pemilik, dikonfirmasi dinas           | Ya                               |
| Organisasi         | OD-14 | RSUD Sultan Imanuddin di luar lingkup S1                                                   | Pemilik                               | Ya                               |
| Organisasi         | OD-15 | Kepala TU dan poskesdes tetap didukung sebagai data, bukan kode                            | Pemilik                               | Ya                               |
| Organisasi         | OD-16 | Kepala UPTD menandatangani ST pegawainya, dengan templat pengganti                         | Dinas bersama bagian hukum            | Tidak                            |
| Anggaran dan nomor | OD-03 | Satu urutan per unit, jenis, dan tahun; kode klasifikasi menunggu dinas kearsipan          | Dinas dan dinas kearsipan             | Sebagian                         |
| Anggaran dan nomor | OD-04 | PPK menerbitkan SPD; tanpa biaya tanpa SPD                                                 | Dinas (PA dan bagian keuangan)        | Tidak                            |
| Anggaran dan nomor | OD-05 | Tabel tarif dan daftar sumber dana diisi admin, bertanggal berlaku                         | Pemilik untuk bentuk; dinas untuk isi | Bentuknya ya                     |
| Anggaran dan nomor | OD-08 | Dua perjalanan berbiaya tidak boleh bersentuhan tanggal                                    | Pemilik, dikonfirmasi bagian keuangan | Ya                               |
| Pelindungan data   | OD-10 | Dinas sebagai pengendali; pejabat pelindungan data ditunjuk dinas                          | Kepala dinas dan bagian hukum         | Tidak                            |

Empat OD (OD-06, OD-08, OD-14, OD-15) dapat dipilih pemilik sekarang. Enam lainnya memerlukan jawaban dinas atau bagian hukum; pertanyaannya ada di §4 supaya dapat dibawa langsung.

## 1. Organisasi

### OD-02 Penyetuju per lembaga

**Pertanyaan.** Siapa saja penyetuju di dinas, puskesmas, rumah sakit, instalasi farmasi, dan laboratorium?

**Usulan yang berlaku sekarang** ([katalog organisasi](../katalog/organisasi.md), alur persetujuan usulan):

| Tingkat                  | Langkah                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Dinas                    | kepala bidang atau kepala subbagian, sekretaris, Kepala Subbagian Verifikasi dan Akuntansi (bila berbiaya), kepala dinas           |
| Puskesmas                | penanggung jawab klaster, pustu, atau poskesdes (bila dari subunit), kepala TU, pejabat keuangan (bila berbiaya), kepala puskesmas |
| Rumah sakit              | kepala seksi (bila dari subunit), kepala subbagian TU selaku pejabat keuangan, direktur                                            |
| Farmasi dan laboratorium | kepala subbagian TU, kepala UPTD                                                                                                   |

| Pilihan                                                                                                      | Akibat                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Terima usulan untuk dinas, puskesmas, rumah sakit; tahan dua UPTD sampai naskah pembentukannya ada (#154) | Baris tiga tingkat pertama berubah menjadi "diputuskan". Dua UPTD tetap usulan; S1 tetap dapat dimulai karena alur adalah data ([ADR-SSK-0010](../adr/0010-hierarki-sebagai-data.md)) |
| B. Terima seluruh usulan sekarang                                                                            | Paling cepat, tetapi dua UPTD berdasar pada pola UPTD lain, bukan naskahnya sendiri                                                                                                   |
| C. Dinas memberi susunan lain                                                                                | Spesifikasi diperbarui di #152; prototipe mungkin perlu diubah                                                                                                                        |

**Rekomendasi: A.** Alur disimpan sebagai data, jadi menahan dua UPTD tidak menahan kode. Bukti yang dibutuhkan: konfirmasi sekretaris dinas atas tiga tingkat pertama.

### OD-06 Penyetuju bila pimpinan sendiri bertugas

**Pertanyaan.** Siapa menyetujui bila kepala UPTD atau kepala dinas sendiri bertugas?

| Pilihan                                                                                                   | Akibat                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A. Kepala UPTD: disetujui kepala dinas. Kepala dinas: ST-nya ditandatangani Bupati dan dibuat di luar SSK | Sama dengan usulan dan [algoritma](../algoritma.md) ALG-003. Tidak ada perubahan spesifikasi                                            |
| B. Kepala UPTD menunjuk Plh yang menyetujui ST-nya sendiri                                                | Bertentangan dengan SOD-02 (pelaksana tidak memutuskan ST-nya) dan membuka risiko [threat-model](../threat-model.md) yang sudah ditutup |
| C. Kepala dinas juga dibuat di SSK, dengan Bupati sebagai pemutus di luar sistem                          | SSK mencatat naskah yang tidak diputuskan di dalamnya; menambah jalur khusus dan akun pejabat di luar dinas                             |

**Rekomendasi: A.** Perbup 79/2022 Pasal 22 menempatkan kepala UPTD di bawah kepala dinas, dan Perbup 2/2024 Pasal 6 ayat (2) huruf a menyebut Bupati untuk kepala perangkat daerah.

### OD-14 RSUD Sultan Imanuddin

**Pertanyaan.** Apakah RSUD Sultan Imanuddin juga memakai SSK?

| Pilihan                           | Akibat                                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A. Di luar lingkup sampai diminta | Tidak ada perubahan. Jenis unit rumah sakit sudah ada, jadi menambahkannya nanti cukup data dan alur      |
| B. Masuk lingkup S1               | Perlu struktur RSUD, penyetujunya, dan uji dengan pegawainya sebelum Gerbang 9; pilot menjadi lebih besar |

**Rekomendasi: A.** RSUD kemungkinan berstatus BLUD dengan tata kelola dan sistem surat sendiri, dan belum ada permintaan dari pihaknya. Memasukkannya sekarang menambah pekerjaan Gerbang 9 tanpa pengguna yang menunggu.

### OD-15 Kepala tata usaha puskesmas dan poskesdes

**Pertanyaan.** Apakah puskesmas tetap memiliki kepala tata usaha, dan bagaimana nasib poskesdes?

| Pilihan                                                                                     | Akibat                                                                                                          |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| A. Keduanya tetap didukung sebagai jenis unit data; tiap puskesmas boleh memakai atau tidak | Sama dengan usulan. Puskesmas tanpa kepala TU memakai penanggung jawab klaster manajemen pada langkah yang sama |
| B. Ikuti Permenkes 19/2024 secara ketat: hapus kepala TU dan poskesdes                      | Alur puskesmas berubah; poskesdes yang masih ada di lapangan tidak dapat membuat ST                             |
| C. Kepala TU wajib di setiap puskesmas                                                      | Puskesmas yang sudah beralih ke klaster tidak cocok dengan data                                                 |

**Rekomendasi: A.** Peralihan ke klaster berlangsung bertahap, dan model data sudah memisahkan jenis unit dari kode ([ADR-SSK-0010](../adr/0010-hierarki-sebagai-data.md)).

### OD-16 Penanda tangan ST pegawai UPTD

**Pertanyaan.** Siapa menandatangani ST perjalanan dinas pegawai UPTD: kepala UPTD atau kepala dinas?

| Pilihan                                                                              | Akibat                                                                                                  |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| A. Kepala UPTD, menurut Perbup 7/2025 Lampiran II                                    | Sama dengan usulan dan contoh cetak                                                                     |
| B. Kepala dinas, menurut Perbup 2/2024 Pasal 6                                       | Alur UPTD mendapat satu langkah tambahan di dinas; antrean kepala dinas bertambah untuk semua puskesmas |
| C. Kepala UPTD untuk tugas tanpa biaya, kepala dinas untuk perjalanan dinas berbiaya | Dua templat penanda tangan; aturan pemilihnya berdasar ada tidaknya biaya                               |

**Rekomendasi: A, dengan B sebagai versi templat cadangan.** Peraturan yang lebih baru memberi wewenang kepada kepala UPTD, tetapi ini tafsir hukum. Bagian hukum yang tepat memutuskannya, bersama OD-04 karena keduanya menyangkut Perbup 2/2024 lawan Perbup 7/2025.

## 2. Anggaran dan nomor

### OD-03 Pola nomor dan buku manual

**Pertanyaan.** Bagaimana pola nomor resmi, dan apakah buku manual tetap berjalan?

| Pilihan                                                                                                                      | Akibat                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A. Satu urutan per unit, jenis, dan tahun di SSK; buku manual ditutup pada tanggal mulai; nomor darurat dari urutan terpisah | Sama dengan usulan dan ALG-004. Kode klasifikasi tetap kolom pengaturan lembaga                      |
| B. Buku manual tetap berjalan, SSK hanya mencatat nomornya                                                                   | Risiko nomor ganda ([threat-model](../threat-model.md)) tetap ada; manfaat penomoran otomatis hilang |
| C. Satu urutan untuk seluruh dinas termasuk UPTD                                                                             | Bertentangan dengan kop dan kewenangan UPTD di Perbup 7/2025                                         |

**Kode klasifikasi** adalah pertanyaan terpisah: 094 menurut Perbup 12/2020, atau susunan Permendagri 83/2022. Jawabannya ada pada dinas kearsipan daerah. SSK tidak perlu menunggu jawaban ini untuk membangun S1, karena pola disimpan sebagai pengaturan.

**Rekomendasi: A.** Bukti yang dibutuhkan: contoh nomor ST yang sah tahun ini dari operator surat, tanpa isi suratnya.

### OD-04 Penerbit SPD dan SPD tanpa biaya

**Pertanyaan.** SPD diterbitkan PPK (Perbup 7/2025) atau PA/KPA (Perbup 2/2024)? Perlukah SPD untuk tugas tanpa biaya?

| Pilihan                                                    | Akibat                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A. PPK; tanpa biaya tanpa SPD                              | Sama dengan usulan dan contoh cetak                                                             |
| B. PA atau KPA; tanpa biaya tanpa SPD                      | Templat SPD pengganti dipakai; `signer_title` berubah; formulir belakang berbeda                |
| C. Penerbit A atau B, dan SPD juga untuk tugas tanpa biaya | Setiap ST luar kantor mendapat SPD; nomor SPD bertambah banyak; langkah keuangan tetap dilewati |

**Rekomendasi: A**, dengan catatan bahwa bagian keuangan dinas yang memutuskan. Praktik nyata di kas daerah lebih menentukan daripada peraturan mana yang lebih baru.

### OD-05 Sumber dana, kode rekening, dan harga satuan

**Pertanyaan.** Sumber dana, kode rekening, dan harga satuan apa yang berlaku?

Ringkasan Perbup 12/2025 dikerjakan di [#149](https://github.com/ahliweb/satusehatkobar/issues/149): Lampiran I adalah batas tertinggi, Lampiran II estimasi, dan perbup itu tidak memuat kode rekening.

| Pilihan                                                                                                                                                                                                | Akibat                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| A. Tabel tarif dan daftar sumber dana diisi admin, dengan rujukan peraturan dan tanggal berlaku; Lampiran I diperiksa sebagai batas, Lampiran II sebagai pembanding yang meminta alasan bila dilampaui | Perlu tabel tarif bertanggal di spesifikasi (#152). Pemeriksaan batas masuk S1 atau ditunda, lihat di bawah |
| B. Daftar pilihan saja, tanpa pemeriksaan tarif di S1                                                                                                                                                  | Sama dengan usulan lama. Paling sederhana; pemeriksaan tarif dilakukan bagian keuangan di luar SSK          |
| C. Ambil dari sistem keuangan daerah                                                                                                                                                                   | Bergantung pada integrasi yang belum ada dan belum diketahui                                                |

**Rekomendasi: B untuk S1, A untuk irisan berikutnya.** Bentuknya dapat diputuskan pemilik sekarang. Isi daftar sumber dana dan kode rekening tetap dari bagian keuangan dinas.

### OD-08 Perjalanan berbiaya yang bersambung

**Pertanyaan.** Bolehkah dua perjalanan berbiaya bersambung di tanggal yang sama?

| Pilihan                                                                                    | Akibat                                                                                                        |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| A. Tidak boleh; tanggal yang bersentuhan dihitung bentrok                                  | Sama dengan ALG-005. Pegawai yang pulang dan berangkat lagi di hari yang sama perlu satu ST dengan dua tujuan |
| B. Boleh bila tanggal selesai satu ST sama dengan tanggal mulai ST lain, dengan peringatan | Perlu aturan uang harian agar hari itu tidak dibayar dua kali; aturan itu belum ada                           |

**Rekomendasi: A.** Perbup 2/2024 Pasal 42 membebankan kerugian perjalanan rangkap kepada pelakunya. Menolak lebih aman daripada mengandalkan pemeriksa. Bila bagian keuangan kemudian meminta B, perubahannya kecil dan terlokalisasi di ALG-005.

## 3. Pelindungan data

### OD-10 Pengendali data dan pejabat pelindungan data

**Pertanyaan.** Siapa pengendali data, pejabat pelindungan data, dan apa dasar hukumnya?

| Pilihan                                                                                                                                          | Akibat                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| A. Dinas Kesehatan sebagai pengendali; pejabat pelindungan data ditunjuk kepala dinas; dasar: pelaksanaan tugas dan kewenangan menurut peraturan | Sama dengan usulan [dpia.md](../dpia.md) §3                           |
| B. Pemerintah kabupaten sebagai pengendali, Diskominfo sebagai pejabat pelindungan data untuk semua sistem daerah                                | DPIA dan register PRC-001 menyebut pihak lain; kontak insiden berubah |

**Rekomendasi: A**, kecuali kabupaten sudah menunjuk pejabat pelindungan data terpusat. Ini wewenang kepala dinas dan bagian hukum; pemilik tidak dapat memutuskannya. Prioritasnya tinggi bila PP 33/2026 memang berlaku 16 Januari 2027, sebelum pilot ([regulasi-dan-standar.md](../regulasi-dan-standar.md) §1).

## 4. Pertanyaan untuk dibawa ke dinas

Ditulis supaya dapat diteruskan apa adanya. Jawaban dicatat dengan jabatan pemberi jawaban, bukan nama.

1. **Sekretaris dinas (OD-02):** Apakah urutan penyetuju ST di dinas, puskesmas, dan RS Pratama Kutaringin pada lampiran sudah sesuai praktik?
2. **Bagian keuangan (OD-04, OD-05):** Siapa yang menandatangani SPD saat ini: PPK atau PA/KPA? Apakah tugas tanpa biaya tetap memakai SPD? Mohon daftar sumber dana dan kode rekening untuk perjalanan dinas.
3. **Bagian hukum (OD-16, OD-10):** Untuk ST pegawai UPTD, Perbup 7/2025 Lampiran II atau Perbup 2/2024 Pasal 6 yang dipakai? Siapa pengendali data dan pejabat pelindungan data untuk aplikasi dinas?
4. **Dinas kearsipan (OD-03):** Kode klasifikasi mana yang dipakai untuk ST dan SPD: Perbup 12/2020 atau Permendagri 83/2022?
5. **Operator surat (OD-03):** Mohon contoh pola nomor ST dan SPD yang sah tahun ini, tanpa isi surat.

## 5. Kaitan standar

Lembar ini tidak mengklaim kesesuaian. Ia menunjukkan kendali mana yang dipengaruhi tiap keputusan.

| Keputusan           | Kendali yang terdampak                                                       |
| ------------------- | ---------------------------------------------------------------------------- |
| OD-02, OD-06, OD-16 | ISO/IEC 27002:2022 5.3 pemisahan tugas; 5.15 dan 5.18 kendali dan hak akses  |
| OD-03               | ISO/IEC 27002:2022 5.33 pelindungan rekaman; ISO 15489-1 pengelolaan rekaman |
| OD-04, OD-05, OD-08 | ISO/IEC 27002:2022 5.3 dan 8.15; kendali internal keuangan daerah            |
| OD-10               | ISO/IEC 27701 peran pengendali; ISO/IEC 27002:2022 5.34; UU 27/2022          |
| OD-14, OD-15        | Lingkup sistem menurut ISO/IEC 27001:2022 klausul 4.3                        |

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
