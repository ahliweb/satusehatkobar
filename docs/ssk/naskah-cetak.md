# Bentuk cetak Surat Tugas dan SPD

## Metadata

- Version: `v0.4.0`
- Last updated: `2026-12-23`
- Changeset: `Bagian 2, 4, dan 6: logo daerah dan logo UPTD tercetak pada kop (REQ-080, #251). Sebelumnya: Bagian 6: kertas berkop pra-cetak belum bisa dipakai, diukur pada cetakan (#251). Sebelumnya: Pangkat dan tingkat biaya dicetak dari jabatan yang dicatat admin lembaga (REQ-078, #249); bagian 5 butir 6 mencatat siapa yang berwenang menetapkan tingkat biaya. Sebelumnya: Bagian 2 dibedakan antara ketentuan dan yang sudah dicetak aplikasi; bagian 3 baru tentang blok templat; bagian 6 mencatat logo, tempat penetapan, dan Kode No. sebagai belum didukung (#250, #251). Sebelumnya: Bagian 4 butir 5: kode klasifikasi jalur kertas ditetapkan 094 (OD-03), belum dipakai di kode. Sebelumnya: Pemetaan pasal tata naskah dinas daerah ke bentuk cetak ST dan SPD.`

Halaman ini menunjukkan ketentuan mana yang diikuti, mana yang hanya usulan, dan mana yang belum dapat dipenuhi. Penyusunnya bukan penasihat hukum.

## 1. Peraturan yang dipakai

| Peraturan | Isi | Keadaan pada 15 Desember 2026 |
| --- | --- | --- |
| [Perbup Kotawaringin Barat 7/2025](https://jdih.kotawaringinbaratkab.go.id/upload/dokumen/Peraturan%20Bupati_Nomor_7_Tahun_2025.pdf) | Tata naskah dinas; mencabut Perbup 24/2011 | Berlaku sejak 3 Maret 2025. Perubahannya tidak ditemukan |
| [Perbup Kotawaringin Barat 2/2024](https://jdih.kotawaringinbaratkab.go.id/upload/dokumen/Peraturan%20Bupati_Nomor_2_Tahun_2024.pdf) | Perjalanan dinas dalam negeri | Berlaku sejak 1 Maret 2024. Perubahannya tidak ditemukan |
| [Perbup Kotawaringin Barat 12/2020](https://ppid.kotawaringinbaratkab.go.id/storage/dokumen/Osf5FN4wGJOXpLHTi9AlBsdFdaq9YFebpeJtwDDo.pdf) | Klasifikasi arsip | Status terhadap Permendagri 83/2022 belum diketahui |

Dua yang pertama dibaca dari naskah resminya, termasuk gambar lampirannya. "Tidak ditemukan" berarti pencarian tidak menghasilkan perubahan, bukan kepastian bahwa tidak ada.

```mermaid
flowchart LR
    P7[Perbup 7/2025<br/>bentuk, kop, paraf,<br/>wewenang tanda tangan] --> T[Templat berversi]
    P2[Perbup 2/2024<br/>isi ST, tingkat biaya,<br/>penerbit SPD] --> T
    T --> ST[Surat Tugas<br/>satu halaman]
    T --> SPD[SPD<br/>depan dan belakang]
    OD[OD-03, OD-04, OD-16] -.menentukan.-> T
```

Diagram menunjukkan dua peraturan yang membentuk templat dan tiga keputusan yang masih dapat mengubahnya.

## 2. Ketentuan dan penerapannya

Kolom Penerapan menggambarkan cetakan aplikasi. Prototipe mencetak bentuk yang sama, dengan tulisan di tempat logonya.

| Hal | Ketentuan | Penerapan |
| --- | --- | --- |
| Kertas | Pasal 24: HVS A4, paling sedikit 70 gram | Ukuran A4 ditetapkan di halaman cetak; jenis kertas urusan operator |
| Kop dinas | Lampiran I bagian II.B: logo daerah di kiri, nama perangkat daerah ditebalkan, perbandingan huruf 3 banding 4, Arial | Sama. Logo daerah tercetak pada surat yang terbit setelah admin lembaga dinas mengunggahnya (REQ-080) |
| Kop puskesmas | Contoh di Lampiran I: pemerintah kabupaten, dinas, nama puskesmas; logo UPTD di kanan | Sama. Logo di kanan diunggah admin lembaga itu sendiri (REQ-080). Dipakai juga untuk rumah sakit, farmasi, dan laboratorium |
| Susunan ST | Lampiran I bagian I.A.2 | Nomor, Dasar, MEMERINTAHKAN, Kepada, Untuk, tempat dan tanggal, tanda tangan. Tempatnya titik-titik untuk diisi tangan |
| Isi paling sedikit ST | Perbup 2/2024 Pasal 6 ayat (3): pemberi tugas, pelaksana, waktu, tempat | Waktu dan tempat menjadi butir 2 dan 3 pada "Untuk" |
| Susunan SPD | Lampiran I bagian I.A.3, dua halaman | Sepuluh baris di depan, delapan bagian di belakang |
| Tingkat biaya | Perbup 2/2024 Pasal 7: A, B, C | Dari jabatan yang dicatat admin lembaga (REQ-078); titik-titik sampai dicatat |
| Nama penanda tangan | Pasal 40: dengan gelar, pangkat, dan NIP | Sama; gelar dari data pegawai, pangkat dari jabatan yang dicatat admin lembaga |
| Plt. dan Plh. | Lampiran II bagian I.2 | Singkatan di depan jabatan yang digantikan |
| Paraf | Pasal 35 dan 36: matriks, paling banyak tiga orang; SPD di lembar pertama | Kotak paraf dicetak dari penyetuju tertinggi di bawah penanda tangan |
| Tinta | Pasal 26: tanda tangan dan paraf biru tua, stempel ungu | Pengingat di layar cetak dan SOP-001 |
| Stempel | Pasal 42 dan 43: hanya pada kertas; UPTD punya stempel sendiri | Urusan operator |
| Tanda tangan elektronik | Pasal 41: kode QR, sertifikat Indonesia, tidak dicetak | Slice E2, [integrasi.md](integrasi.md). Tanpa kotak paraf dan stempel |

## 3. Blok templat yang membentuk susunan itu

Templat adalah daftar blok yang disusun admin lembaga di layar Templat naskah. Susunan Lampiran I terbentuk dari blok berikut, menurut urutannya. Server baru belum punya templat. Selama daftar bloknya kosong, tombol "Pakai susunan baku" mengisinya dengan susunan di bawah; admin tetap memeriksa, menyimpan draf, dan meminta admin lain menerbitkannya.

| Naskah | Blok |
| --- | --- |
| ST | Kop surat, Isi Surat Tugas, Kotak paraf, Tanda tangan |
| SPD | Kop surat, Formulir SPD, Kotak paraf, Tanda tangan, Halaman belakang SPD |

Blok lain (judul, paragraf, nilai, daftar pelaksana, tujuan) tetap ada untuk naskah yang bentuknya berbeda. Surat yang sudah terbit tidak mengikuti templat baru: isinya dibekukan saat terbit. Sebaliknya, bentuk tiap blok milik aplikasi, bukan templat: surat baru dari templat lama memakai daftar blok templat itu dengan bentuk blok yang sekarang.

## 4. Yang tidak diatur dan menjadi usulan

| Hal | Keadaan di peraturan | Usulan |
| --- | --- | --- |
| Huruf naskah penugasan | Pasal 28 hanya mengatur pengaturan, penetapan, korespondensi, dan khusus | Arial 12, sama dengan korespondensi. Formulir SPD 10 supaya muat |
| Ruang tepi naskah penugasan | Pasal 30 hanya mengatur korespondensi dan khusus | Kiri 3 cm, kanan 2 cm, bawah 2,5 cm. Halaman belakang SPD boleh lebih rapat di bawah |
| Kop untuk ST bidang | Tidak disebut | Memakai kop dinas, bukan nama bidang |
| Ukuran logo | Lampiran I menunjukkan letaknya, tanpa ukuran | Paling lebar dan paling tinggi 22 mm, perbandingan sisinya tetap |
| Salah ketik pada formulir SPD | Tiga kata di bagian PERHATIAN | Ejaannya diperbaiki; maknanya sama |

## 5. Yang belum selaras

1. **Penerbit SPD.** Perbup 7/2025 menyebut Pejabat Pembuat Komitmen. Perbup 2/2024 menyebut Pengguna Anggaran atau kuasanya, dan formulir belakangnya juga berbeda. SSK memakai yang lebih baru dan menyiapkan yang lain sebagai versi templat (OD-04).
2. **Penanda tangan ST di UPTD.** Perbup 7/2025 memberi wewenang kepada kepala UPTD. Perbup 2/2024 menyebut kepala perangkat daerah untuk perjalanan dinas pejabat eselon III ke bawah (OD-16).
3. **Perjalanan dinas kepala dinas** ditandatangani Bupati, sehingga berada di luar SSK (OD-06).
4. **SPD untuk setiap perjalanan dinas.** Perbup 2/2024 Pasal 6 mensyaratkan ST dan SPD sekaligus. SSK menerbitkan SPD hanya bila ada biaya, dengan anggapan bahwa tugas tanpa biaya bukan perjalanan dinas yang dibebankan ke APBD. Anggapan ini perlu dikonfirmasi bersama OD-04.
5. **Kode klasifikasi.** Perbup 12/2020 memakai angka 094 untuk perjalanan pegawai. Permendagri 83/2022 memakai susunan lain. Pemilik menegaskan 22 Desember 2026 (OD-03): jalur kertas memakai 094, dan lembaga yang memakai SRIKANDI mengikuti SRIKANDI. Keabsahan hukumnya tidak diperiksa. Kode itu belum dipakai di mana pun: pola nomor resmi belum ditetapkan, dan "Kode No." pada SPD dicetak sebagai titik-titik.
6. **Siapa menetapkan tingkat biaya.** Menurut Perbup 2/2024, PA atau KPA berwenang menetapkan tingkat biaya dan alat angkut saat SPD terbit (Pasal 6 ayat (5)), dan tingkat bagi pegawai di luar ASN ditetapkan PA atau KPA (Pasal 7 ayat (2)). Di SSK admin lembaga mencatat satu tingkat per pegawai, dan SPD mencetak tingkat yang berlaku saat ST diajukan. Penetapan yang berbeda untuk satu perjalanan belum punya tempat di SSK.

## 6. Yang belum didukung

- **Kertas berkop pra-cetak.** Pakai kertas polos: teks kop SSK tercetak 1,2 cm dari tepi atas, jadi menimpa kop pada kertas. Templat tanpa blok Kop surat tidak menolong, karena judul surat lalu tercetak 1,6 cm dari tepi atas. Diukur pada PDF 23 Desember 2026. Pemilik memilih logo di aplikasi (OD-30), bukan kertas berkop.
- **Tempat penetapan** dan **Kode No.** belum punya sumber data. Keduanya dicetak sebagai titik-titik.
- **Mengisi pangkat dan tingkat biaya banyak pegawai sekaligus.** Admin lembaga mengisinya satu per satu di layar Unit dan pejabat; belum ada impor.
- **Kata penyambung** (Pasal 29) pada ST yang lebih dari satu halaman. ST dengan sampai empat pelaksana muat di satu halaman.
- **Isian yang sangat panjang** menambah halaman. Satu halaman untuk ST dan dua halaman untuk SPD berlaku untuk isian sepanjang contoh.
- Lembar tambahan untuk SPD dengan lebih dari empat tujuan. Semua tempat tetap tercetak, sebagai tabel dan bukan kotak I sampai VI.
- Pengikut pada SPD. Kolomnya dicetak kosong karena tanggal lahir keluarga belum dinilai di [dpia.md](dpia.md).
- Tembusan (Pasal 32). Contoh ST tidak memuatnya.

## 7. Cara memeriksa

Contoh cetaknya ada di [`design/prototype/samples/`](../../design/prototype/samples/duty-and-travel-letters.pdf). `bun run ssk:prototype:check` mencetak ST dan SPD prototipe menjadi PDF dan memastikan jumlah halamannya; uji peramban `ssk-letter-print.e2e.ts` melakukan hal yang sama atas surat yang dibuat fungsi cetak aplikasi dari data contoh. Kesesuaian akhirnya diperiksa operator surat dengan membandingkan cetakan dan Lampiran I pada uji UXT-005.

## Changelog

### 2026-12-23 - v0.4.0

- Bagian 2: kop memuat logo daerah dan logo UPTD yang diunggah admin lembaga (REQ-080, OD-30, #251). Butir itu keluar dari bagian 6.
- Bagian 4: ukuran logo 22 mm adalah usulan, karena lampirannya hanya menunjukkan letaknya.
- Bagian 6: kertas berkop pra-cetak tetap tidak didukung, dan menjadi butir sendiri.

### 2026-12-23 - v0.3.1

- Bagian 6 dibetulkan: kertas berkop pra-cetak disebut dapat dipakai, padahal cetakan SSK menimpa kopnya (#251). Pemilik memilih logo di aplikasi (OD-30).

### 2026-12-22 - v0.3.0

- Pangkat dan tingkat biaya dicetak dari jabatan yang dicatat admin lembaga (REQ-078, #249). Butir itu keluar dari daftar yang belum didukung.
- Bagian 5 butir 6 baru: siapa yang berwenang menetapkan tingkat biaya menurut Perbup 2/2024, dan apa yang belum dapat dicatat SSK.

### 2026-12-22 - v0.2.0

- Aplikasi mencetak susunan ST dan formulir SPD menurut Lampiran I (REQ-049, #250). Versi sebelumnya menulis susunan itu sebagai penerapan, padahal baru prototipe yang mencetaknya.
- Bagian 3 baru; bagian sesudahnya bergeser satu nomor.
- Logo, tempat penetapan, dan Kode No. dicatat sebagai belum didukung.

### 2026-12-22 - v0.1.1

- Bagian 5 butir 5 (saat itu bagian 4): penegasan pemilik 22 Desember 2026 atas kode klasifikasi (OD-03), dan keadaannya di aplikasi.

### 2026-12-15 - v0.1.0

- Versi awal.
