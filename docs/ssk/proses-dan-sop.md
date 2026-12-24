# Proses dan SOP

## Metadata

- Version: `v0.1.7`
- Last updated: `2026-12-24`
- Changeset: `SOP-002: peran dan faktor kedua Plt atau Plh, dan agenda yang terbuka baginya (OD-31, #292). Sebelumnya: SOP-010 baru: memasang logo kop surat (REQ-080, #251). Sebelumnya: SOP-009 baru: mengisi daftar sumber dana dan kode rekening (REQ-079, #260). Sebelumnya: SOP-002: jadwal tinjauan register menunjuk OD-29. Sebelumnya: SOP-008: mutasi boleh dicatat sebelum harinya (#254). Sebelumnya: SOP-008 baru: mencatat pangkat, jabatan, dan tingkat biaya pegawai (REQ-078, #249). SOP-002 langkah 4: kode autentikator, bukan kata sandi. Sebelumnya: Tugas mendesak: tidak ada jalur mendesak; terlambat sesudah 2 hari kerja (OD-07). Sebelumnya: Langkah 7: model proses dan prosedur kerja slice S1, E1, dan E2, belum disahkan.`

Naskah ini draf teknis. SOP resmi disahkan pejabat berwenang dengan nomor dan tanda tangan; agen dan pengembang tidak mengisinya.

## BPM-001 Dari agenda ke surat bertanda tangan

```mermaid
flowchart TB
    subgraph Pegawai
        A1[Susun agenda] --> A2[Susun ST]
        A3[Perbaiki]
        A4[Berangkat]
    end
    subgraph Pejabat unit
        B1{Agenda perlu?}
        B2{ST layak?}
    end
    subgraph Keuangan
        C1{Biaya wajar<br/>dan tidak ganda?}
    end
    subgraph Pejabat akhir
        D1{Setujui?}
        D2[Tanda tangan basah]
    end
    subgraph Operator surat
        E1[Terbitkan dan cetak]
        E2[Unggah pindaian]
    end
    A1 --> B1 -->|ya| A2
    A2 --> B2 -->|ya, berbiaya| C1 -->|ya| D1
    B2 -->|ya, tanpa biaya| D1
    B2 -->|kembalikan| A3
    C1 -->|kembalikan| A3
    D1 -->|kembalikan| A3 --> B2
    D1 -->|ya| E1 --> D2 --> E2 --> A4
```

Diagram menunjukkan lima pelaku dan menegaskan bahwa perbaikan selalu kembali ke pejabat unit.

Langkah setelah persetujuan di atas berlaku untuk jalur kertas. Jalur TTE dan SRIKANDI ada di [integrasi.md](integrasi.md) bagian 1.

### Pengecualian

| Keadaan | Yang dilakukan |
| --- | --- |
| Pejabat tidak ada | Admin menetapkan Plt atau Plh dengan dasar tertulis (SOP-002) |
| Tugas mendesak sebelum persetujuan selesai | Tidak ada jalur mendesak (OD-07, keputusan pemilik 17 Desember 2026). Langkah yang terbuka lebih dari 2 hari kerja ditandai terlambat; pejabat yang berhalangan digantikan Plh |
| Surat terbit salah | Pejabat akhir mencabut, lalu ST baru dibuat (SOP-003) |
| Aplikasi tidak dapat dipakai | Cara manual, dicatat menyusul. Nomor manual harus dari urutan terpisah (OD-03) |

## SOP-001 Menerbitkan dan mengarsipkan ST

| No | Pelaku | Kegiatan | Keluaran |
| --- | --- | --- | --- |
| 1 | Operator surat | Buka ST berstatus disetujui dan periksa pratinjau | Pratinjau benar |
| 2 | Operator surat | Pilih tanggal naskah lalu terbitkan | Nomor dan dokumen |
| 3 | Operator surat | Cetak ST dan setiap SPD di HVS A4; SPD bolak-balik | Cetakan |
| 4 | Pejabat yang menyetujui | Paraf pada kotak paraf, tinta biru tua | Cetakan berparaf |
| 5 | Kepala lembaga untuk ST, penerbit SPD untuk SPD | Tanda tangani, tinta biru tua | Naskah bertanda tangan |
| 6 | Operator surat | Bubuhkan stempel lembaga, tinta ungu | Naskah sah |
| 7 | Operator surat | Pindai sebagai PDF lalu unggah | Status ditandatangani |
| 8 | Pelaksana | Bawa naskah; mintakan pengesahan tiba dan berangkat di halaman belakang SPD | SPD terisi |

Warna tinta dan letak paraf mengikuti Perbup 7/2025 Pasal 26, 35, dan 36 ([naskah-cetak.md](naskah-cetak.md)). Bila nomor pada pratinjau tidak sesuai buku, jangan terbitkan; hubungi admin lembaga.

## SOP-002 Menetapkan Plt atau Plh

1. Terima keputusan atau surat perintah tertulis.
2. Buka Unit dan pejabat, pilih jabatannya.
3. Isi nama, kapasitas, nomor keputusan, tanggal mulai, dan tanggal akhir.
4. Masukkan kode dari aplikasi autentikator.
5. Pastikan akunnya berperan Pejabat dan sudah mendaftarkan faktor kedua. Tanpa keduanya ia tidak dapat memutuskan.
6. Beri tahu pejabat yang ditunjuk.

Penempatannya di data kepegawaian tidak perlu diubah. Selama masa jabatannya, Plt atau Plh kepala unit melihat dan memutuskan agenda unit itu; sesudahnya agenda itu tertutup lagi baginya (OD-31).

Register ditinjau auditor setiap (ditetapkan pemilik; belum ditetapkan, OD-29) untuk mengurangi THR-003.

## SOP-003 Mencabut surat terbit

1. Pejabat akhir membuka dokumen dan memilih Cabut.
2. Isi alasan dan verifikasi ulang.
3. Operator menarik cetakan yang sudah beredar.
4. Pegawai membuat ST baru bila tugas tetap berjalan.

## SOP-004 Permohonan subjek data

1. Terima permohonan tertulis dan pastikan identitas pemohon.
2. Catat tanggal terima dan jenis permohonan.
3. Jalankan ekspor subjek data untuk permohonan akses.
4. Untuk koreksi, perbaiki di data kepegawaian; dokumen terbit tidak diubah.
5. Untuk penghapusan, mintakan pendapat unit kearsipan.
6. Jawab tertulis dalam batas waktu yang ditetapkan (OD-10).

## SOP-005 Membagikan jadwal ke wilayah (slice E1)

1. Pejabat unit membuka agenda yang sudah dikonfirmasi dan memilih Bagikan ke wilayah.
2. Tulis judul yang dapat dibaca warga. Jangan menyalin judul internal tanpa membacanya lagi.
3. Pilih wilayah. Pilih wilayah terkecil yang benar-benar perlu tahu.
4. Periksa daftar yang akan melihat, lalu nyatakan bahwa ringkasan tidak mengungkap kondisi kesehatan warga.
5. Sehari sebelum kegiatan, lihat siapa yang belum menandai diterima dan hubungi dengan cara biasa.

**Jangan dibagikan, usulan:** penyelidikan kasus, pelacakan kontak, kunjungan rumah ke satu keluarga, dan kegiatan yang namanya sendiri menyebut penyakit menular tertentu di wilayah sempit. Untuk kegiatan itu petugas berbicara langsung dengan keluarga atau perangkat yang berwenang. Daftar resminya ditetapkan dinas (OD-13).

## SOP-006 Memberi dan mengakhiri akses mitra (slice E1)

1. Terima permohonan tertulis dari kecamatan atau desa, memuat nama, jabatan, wilayah, dan masa jabatan.
2. Pastikan orangnya tidak punya akun pegawai.
3. Kirim undangan, lalu isi jenjang, wilayah, dasar penunjukan, dan tanggal akhir.
4. Setiap tiga bulan, minta desa memastikan daftar ketua RW dan RT masih benar.
5. Akhiri akses pada hari yang sama saat pergantian diberitahukan.

Menurut Permendagri 18/2018 masa jabatan pengurus RT dan RW lima tahun. Tanggal akhir diisi menurut keputusannya, bukan dihitung sistem.

## SOP-007 Menandatangani secara elektronik (slice E2)

1. Kepala lembaga membuka Tanda tangan elektronik dan membaca berkasnya sampai selesai.
2. Tekan Minta kode OTP. Kode dikirim BSrE ke e-mail dinas.
3. Masukkan kode sendiri. **Kode dan passphrase tidak diberikan kepada siapa pun**, termasuk operator, admin, atau petugas bantuan.
4. Setelah berstatus ditandatangani, operator membagikan berkas PDF-nya. Cetakan dari berkas itu hanya salinan.
5. Operator mendaftarkannya di SRIKANDI dan mencatat nomornya.

Bila layanan tidak dapat dihubungi dan petugas harus segera berangkat, operator mengalihkan ST ke kertas dengan alasan, lalu mengikuti SOP-001. Bila sertifikat pejabat habis atau dicabut, hubungi pengelola sertifikat di Diskominfo.

## SOP-008 Mencatat pangkat, jabatan, dan tingkat biaya pegawai

Pelakunya admin lembaga tempat pegawai itu bekerja. Lakukan saat pegawai baru masuk, naik pangkat, berganti jabatan, atau pindah unit.

1. Siapkan keputusan kepegawaiannya. Untuk pegawai di luar ASN, minta tingkat biaya yang ditetapkan PA atau KPA (Perbup 2/2024 Pasal 7 ayat (2)).
2. Buka Unit dan pejabat, bagian Pangkat dan jabatan pegawai. Cari namanya, atau pilih Belum diisi untuk melihat yang tersisa.
3. Pilih Isi atau Perbarui, lalu tulis pangkat dan golongan, jabatan seperti pada surat, tingkat biaya, dan tanggal mulai berlaku menurut keputusannya. Pangkat pegawai di luar ASN dikosongkan.
4. Periksa barisnya setelah disimpan. Bila salah ketik, simpan isian yang benar dengan tanggal mulai yang sama; isian yang salah dibatalkan dan tetap tersimpan.

ST memakai isian pada hari pengajuannya. Bila perubahan harus ikut tercetak pada ST yang masih ditinjau, pejabat mengembalikannya lalu pembuatnya mengajukan lagi.

Pegawai yang pindah unit dicatat ulang oleh lembaga barunya mulai hari kepindahannya, dengan tanggal mulai paling awal hari itu. Mutasinya sendiri boleh dicatat di data kepegawaian lebih awal: sampai harinya SSK memakai unit lamanya, dan lembaga lama tidak dapat mencatat jabatan yang mulai pada atau sesudah hari itu.

## SOP-009 Mengisi daftar sumber dana dan kode rekening

Pelakunya admin lembaga dinas. Lakukan sebelum ST berbiaya yang pertama, saat tahun anggaran berganti, dan saat puskesmas atau UPTD meminta sumber dana yang belum ada, misalnya BLUD.

1. Minta daftar resminya kepada bagian keuangan: kode dan keterangan setiap sumber dana dan kode rekening perjalanan dinas.
2. Buka Sumber dana dan rekening, lalu pilih Tambah butir. Tulis kodenya persis seperti pada dokumen anggaran, karena kode itulah yang tercetak pada SPD. Keterangannya dibaca pembuat ST saat memilih.
3. Nonaktifkan butir yang tidak dipakai lagi. Butir tidak dihapus dan kodenya tidak dapat diubah; bila kodenya salah, termasuk huruf besar kecilnya, nonaktifkan lalu tambahkan yang benar.

Butir nonaktif tidak dapat dipilih lagi. Draf yang memakainya baru dapat diajukan setelah pembuatnya memilih butir lain. ST yang sudah diajukan dan surat yang sudah terbit tidak berubah.

## SOP-010 Memasang logo kop surat

Admin lembaga dinas memasang logo daerah; admin puskesmas atau UPTD memasang logo lembaganya sendiri. Lakukan sebelum surat pertama terbit, karena surat yang terbit tanpa logo tetap tanpa logo.

1. Siapkan berkas logo resminya; dinas yang menyediakannya. Pakai PNG atau JPEG paling besar 1 MB dan 4000 piksel per sisi. PNG berlatar bening paling rapi di kertas.
2. Buka Unit dan pejabat, bagian Logo kop surat. Pilih berkasnya, periksa pratinjaunya, lalu simpan.
3. Cetak satu surat yang terbit sesudahnya. Bandingkan kopnya dengan contoh di Lampiran I Perbup 7/2025 sebelum surat itu ditandatangani.

Mengganti atau melepas logo hanya berlaku bagi surat yang terbit sesudahnya. Bila sebuah surat terlanjur terbit dengan logo yang salah dan harus diganti, ikuti SOP-003.

## Changelog

### 2026-12-24 - v0.1.7

- SOP-002: langkah baru untuk peran dan faktor kedua; penempatan tidak perlu diubah karena agenda unit yang dipimpin terbuka selama masa jabatannya (OD-31, #292).

### 2026-12-23 - v0.1.6

- SOP-010 baru: memasang logo daerah dan logo UPTD pada kop surat (REQ-080, OD-30, #251).

### 2026-12-23 - v0.1.5

- SOP-009 baru: mengisi daftar sumber dana dan kode rekening (REQ-079, OD-05, #260).

### 2026-12-23 - v0.1.4

- SOP-002: jadwal tinjauan register pejabat dicatat sebagai keputusan terbuka OD-29.

### 2026-12-22 - v0.1.3

- SOP-008: mutasi boleh dicatat di data kepegawaian sebelum harinya; SSK memakai unit barunya mulai hari itu (#254).

### 2026-12-22 - v0.1.2

- SOP-008 baru: mencatat pangkat, jabatan, dan tingkat biaya pegawai (REQ-078, #249).
- SOP-002 langkah 4 disamakan dengan [access-control.md](access-control.md) bagian 4: verifikasi ulang memakai kode autentikator, bukan kata sandi.

### 2026-12-17 - v0.1.1

- Tugas mendesak: tidak ada jalur mendesak; terlambat sesudah 2 hari kerja (OD-07).

### 2026-12-15 - v0.1.0

- Versi awal.
