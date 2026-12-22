# Integrasi TTE BSrE dan SRIKANDI

## Metadata

- Version: `v0.1.3`
- Last updated: `2026-12-22`
- Changeset: `Isi paket naskah: kode klasifikasi mengikuti SRIKANDI (OD-03). Sebelumnya: OD-18 dan OD-19 diputuskan (SPD tetap cetak, OTP lewat e-mail dinas); OD-20 sikap sementara; petunjuk publik pemakaian SRIKANDI. Sebelumnya: OD-01 diputuskan: pemberi nomor mengikuti jalur lembaga.`

**Keadaan: rancangan dan simulasi.** Belum ada sambungan ke BSrE maupun SRIKANDI, dan belum ada kode fiturnya. Tiga hal harus datang dari luar sebelum dapat disambungkan; daftarnya di bagian 7.

## 1. Tiga jalur naskah

Setiap lembaga memakai satu jalur untuk Surat Tugas. Jalurnya data berversi, bukan pengaturan di kode.

```mermaid
flowchart LR
    A[ST disetujui<br/>di SSK] --> M{Jalur lembaga}
    M -->|kertas| P1[Cetak, tanda tangan basah,<br/>pindai]
    M -->|TTE lewat SSK| T1[SSK menomori dan<br/>membuat PDF]
    T1 --> T2[Pejabat menandatangani<br/>dengan sertifikat BSrE]
    T2 --> T3[Didaftarkan sebagai arsip<br/>di SRIKANDI]
    M -->|SRIKANDI| S1[Naskah dibuat, dinomori,<br/>dan ditandatangani di SRIKANDI]
    S1 --> S2[Nomornya dicatat di SSK]
```

Diagram menunjukkan bahwa persetujuan selalu di SSK; yang berbeda hanya tempat naskah dinomori dan ditandatangani.

| | Kertas | TTE lewat SSK | SRIKANDI |
| --- | --- | --- | --- |
| Pemberi nomor | SSK | SSK | SRIKANDI |
| Tempat tanda tangan | Kertas | SSK, sertifikat BSrE | SRIKANDI, sertifikat BSrE |
| Arsip resmi | Pindaian | Didaftarkan ke SRIKANDI | SRIKANDI |
| Yang dibutuhkan | Tidak ada | Esign Client Service di jaringan daerah | Akun SRIKANDI |
| Kelebihan | Berjalan hari ini | Pejabat cukup membuka satu aplikasi | Paling dekat dengan bunyi aturan |
| Kekurangan | Harus bertemu kertas | Keabsahannya perlu dipastikan (OD-17) | Operator bekerja di dua aplikasi |

**Keputusan OD-01 (pemilik, 15 Desember 2026):** pemberi nomor mengikuti jalur lembaga seperti tabel di atas. **Usulan urutan:** mulai dengan kertas, lalu SRIKANDI untuk lembaga yang sudah memakainya. TTE lewat SSK disiapkan penuh, tetapi baru dinyalakan setelah OD-17 dijawab.

### Mengapa OD-17 menentukan

Perbup 7/2025 Pasal 17 menyebut dua cara membuat naskah dinas elektronik: aplikasi umum bidang kearsipan dinamis, atau aplikasi pengolah kata atau data. Yang pertama adalah SRIKANDI. Apakah SSK termasuk yang kedua adalah pertanyaan hukum, dan penyusun dokumen ini tidak berwenang menjawabnya.

## 2. BSrE: yang sudah diketahui

Sumbernya [Petunjuk Teknis API Esign Client Service](https://jdih.bintankab.go.id/upload/peraturan/pdf-petunjuk-teknis-api-esign-client-service-v221-sign-2_compress.pdf), BSrE, Januari 2024.

| Hal | Menurut petunjuk teknis | Akibat pada SSK |
| --- | --- | --- |
| Letak layanan | Dipasang di server instansi | Dikelola Diskominfo, bukan oleh SSK (OD-20: sikap sementara pemilik, menunggu Diskominfo) |
| Yang dikirim ke BSrE | Hanya hash dokumen | Isi ST tidak meninggalkan jaringan daerah |
| Pengenal penanda tangan | NIK **atau** e-mail | SSK memakai e-mail dinas; NIK tidak dikumpulkan |
| Bukti kehendak | Passphrase **atau** OTP lewat e-mail | OTP lewat e-mail dinas (OD-19, keputusan pemilik 17 Desember 2026) |
| Keadaan sertifikat | Sembilan; hanya ISSUE yang dapat menandatangani | Diperiksa sebelum tombolnya muncul |
| Autentikasi aplikasi | Basic Auth | Kredensial server, terpisah untuk pengembangan dan produksi |
| Lisensi | Untuk sistem yang dibangun instansi pemerintah, dengan izin BSrE | Izin diurus pemilik |

Bagian yang dipakai SSK disalin ke `kontrak/bsre-esign.yaml`: periksa keadaan, minta OTP, tanda tangani, dan verifikasi. `bun run ssk:mock:esign` menjalankan simulasinya.

**Yang belum pasti.** Petunjuk teknis itu tidak merinci bentuk jawaban keadaan pengguna, jawaban OTP, dan pesan galat. Versinya juga hampir tiga tahun. Salinan kontrak wajib dicocokkan dengan layanan pengembangan BSrE sebelum adaptor dibuat.

## 3. Alur menandatangani

```mermaid
sequenceDiagram
    autonumber
    participant K as Kepala lembaga
    participant S as SSK
    participant E as Esign Client Service<br/>jaringan daerah
    participant B as BSrE
    K->>S: buka berkas, sidik jari tampil
    S->>E: keadaan sertifikat (e-mail)
    E-->>S: ISSUE
    K->>S: Minta kode OTP
    S->>E: minta OTP untuk 1 berkas
    B-->>K: kode lewat e-mail dinas
    K->>S: kode dan sidik jari yang dilihat
    S->>S: cocokkan sidik jari, catat signing, COMMIT
    S->>E: PDF dan kode
    E->>B: hash saja
    B-->>E: tanda tangan
    E-->>S: PDF bertanda tangan
    S->>E: verifikasi
    E-->>S: utuh, nama penanda tangan
    S->>S: cocokkan nama, simpan berkas, catat signed, COMMIT
    S-->>K: Ditandatangani
```

Diagram menunjukkan bahwa tidak ada transaksi database yang terbuka selama SSK menunggu BSrE, dan dokumen baru dianggap ditandatangani setelah diverifikasi.

- **Jabatan dan sertifikat diperiksa terpisah.** Sertifikat membuktikan orangnya. Register pejabat membuktikan wewenangnya hari itu. Keduanya harus cocok.
- **Kode tidak pernah disimpan.** Ia hanya ada di memori selama satu permintaan. Rute ini tidak mencatat isi permintaan, dan kunci idempotensi menyimpan hasil saja.
- **Putus di tengah jalan** menghasilkan keadaan `unknown`. Mengulang aman karena berkasnya sama, dan hanya satu hasil yang disimpan serta dibagikan.
- **Kotak paraf tidak dicetak** pada berkas elektronik. Pasal 35 ayat (5) menyatakan paraf elektronik berupa catatan riwayat di basis data, dan buku keputusan SSK sudah berbentuk itu. Stempel juga tidak dipakai (Pasal 42).

## 4. Kode QR dan halaman keaslian

Pasal 41 mewajibkan kode QR beserta nama dan jabatan penanda tangan. Kodenya menuju halaman keaslian SSK.

Halaman itu satu-satunya bagian SSK yang terbuka tanpa akun. Isinya: jenis naskah, nomor, tanggal, jabatan penanda tangan, dan keadaannya (sah atau dicabut). **Nama pelaksana, tujuan, dan uraian tugas tidak ditampilkan.** Kode berisi 128 bit acak sehingga tidak dapat ditebak, dan permintaan dibatasi per alamat jaringan.

Berkas bertanda tangan tidak dapat ditarik kembali dari orang yang sudah menerimanya. Karena itu pencabutan hanya terlihat di halaman ini.

## 5. SRIKANDI: yang sudah dan belum diketahui

| Hal | Keadaan |
| --- | --- |
| Pengelola | ANRI; akun daerah diminta lewat surat kepala daerah ([FAQ ANRI](https://layanan.arsip.go.id/knowledgebase.php?article=3)) |
| Yang perlu disiapkan daerah | Tata naskah, klasifikasi arsip, jadwal retensi, dan klasifikasi keamanan arsip |
| Tanda tangan | BSrE atau manual |
| Antarmuka untuk aplikasi lain | Disebut tersedia sebagai pengelolaan API di [kerangka acuan 2024](https://anri.go.id/storage/attachment/2024%20-%20Paket%202%20-%20KAK%20SRIKANDI.pdf), yang juga merencanakan panduan interoperabilitas |
| Spesifikasi antarmuka itu | **Tidak ditemukan untuk umum.** Harus diminta ke ANRI |
| Pemakaian di Kotawaringin Barat | **Belum dipastikan secara tertulis.** Petunjuk publik: dinas kearsipan memakai SRIKANDI dan melatih admin perangkat daerah pada November 2023; dinas kesehatan tidak disebut ([sumber publik](riset/k09-k10-k12-sumber-publik.md) bagian 3) |

Karena spesifikasinya belum ada, SSK **tidak** menuliskan alamat atau isian API SRIKANDI. Yang dirancang adalah batasnya, sehingga salah satu dari dua adaptor dapat dipasang di belakangnya.

| Adaptor | Cara kerja | Kapan |
| --- | --- | --- |
| `manual` | Operator membuka paket naskah, menyalin isiannya ke SRIKANDI, lalu mencatat nomornya | Dapat dipakai begitu slice E2 selesai |
| `api` | Pekerja mengirim naskah dan membaca nomornya | Setelah ANRI memberi spesifikasi dan kredensial |

Mengisi layar SRIKANDI secara otomatis dengan robot peramban **ditolak**: rapuh, memakai kata sandi orang, dan melewati kendali ANRI.

### Isi paket naskah

| Isian | Asalnya di SSK |
| --- | --- |
| Jenis naskah | Surat Tugas |
| Perihal dan isi | Cuplikan dokumen |
| Kode klasifikasi | Mengikuti SRIKANDI; SSK tidak mengisinya (OD-03, penegasan 22 Desember 2026) |
| Sifat | Biasa |
| Penanda tangan | Jabatan langkah akhir |
| Tujuan | Pelaksana ST |
| Berkas | PDF bertanda tangan, bila dari jalur TTE |

## 6. SPD tetap di atas kertas

Halaman belakang SPD harus diisi dan ditandatangani pejabat di tempat tujuan. Selama pengesahan itu memakai tinta, SPD elektronik tidak menghilangkan kertasnya. Keputusan pemilik (OD-18, 17 Desember 2026): TTE hanya untuk ST, dan SPD tetap berbentuk cetak.

## 7. Yang dibutuhkan dari luar

| Nomor | Kebutuhan | Dari | Menahan |
| --- | --- | --- | --- |
| 1 | Pendapat tentang Pasal 17 (OD-17) | Bagian hukum, dinas kearsipan | Jalur TTE |
| 2 | Izin, pemasangan, dan kredensial Esign Client Service untuk pengembangan | Diskominfo dan BSrE | Jalur TTE |
| 3 | Sertifikat aktif dan e-mail dinas setiap kepala lembaga | Pejabat bersangkutan | Jalur TTE |
| 4 | Kepastian pemakaian SRIKANDI di daerah dan akun operator | Dinas kearsipan | Jalur SRIKANDI |
| 5 | Spesifikasi antarmuka dan kredensial | ANRI | Adaptor `api` saja |

Kredensial tidak dikirim lewat percakapan, issue, atau repo. Operator memasukkannya langsung ke server.

## 8. Cara mengujinya tanpa sambungan

1. `bun run ssk:mock:esign` menjawab keempat operasi BSrE dan galatnya.
2. Prototipe menyediakan ketiga jalur: dinas memakai kertas, puskesmas memakai TTE, dan instalasi farmasi memakai SRIKANDI. Kodenya simulasi dan tampil di layar.
3. Sebelum pilot, uji yang sama dijalankan terhadap layanan pengembangan BSrE dengan sertifikat uji. Dokumen hasilnya bukan naskah dinas.

## Changelog

### 2026-12-22 - v0.1.3

- Isi paket naskah: kode klasifikasi tidak lagi menunggu OD-03; lembaga yang memakai SRIKANDI mengikuti SRIKANDI (penegasan pemilik 22 Desember 2026).

### 2026-12-17 - v0.1.2

- OD-18 dan OD-19 diputuskan (SPD tetap cetak, OTP lewat e-mail dinas); OD-20 sikap sementara.
- Bagian 5: petunjuk publik pemakaian SRIKANDI di daerah (#157), belum konfirmasi tertulis.

### 2026-12-15 - v0.1.1

- OD-01 diputuskan pemilik; §1 mencatat keputusannya (#148).

### 2026-12-15 - v0.1.0

- Versi awal.
