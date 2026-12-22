# Buku tamu

## Metadata

- Version: `v0.2.1`
- Last updated: `2026-12-22`
- Changeset: `Bagian 6: kalimat pembuka membedakan baris yang sudah diputuskan dari yang masih terbuka. Sebelumnya: Foto tamu dipakai dan wajib di kedua saluran (keputusan pemilik 17 Desember 2026, OD-23 bagian foto): REQ-074 sampai REQ-076, tabel awcms_ssk_guest_photos, izin ssk.guest_photos.read, THR-028. Angka OD-23 dan masa simpan foto tetap terbuka. Sebelumnya: alamat isian titik memakai domain produk ssk.dinkes.top dan ssk-staging.dinkes.top.`

Buku tamu menggantikan buku tamu kertas di setiap meja penerimaan dinas kesehatan, dari lobi dinas sampai pustu. Petugas mencatat tamu, atau tamu mengisi sendiri dari ponselnya dengan memindai kode QR di meja. Kata sandi titik dapat diaktifkan atau dimatikan oleh admin per titik.

**Keadaan sekarang:** spesifikasi, kontrak API, dan prototipe. **Belum ada kodenya.** Slice T1 tunduk pada aturan yang sama dengan slice lain: tidak ada tabel, izin, rute, atau layar `ssk` sebelum [Gerbang 9](gerbang-9.md) lolos untuk slice ini.

## 1. Kolom buku tamu

Kolom minimum mengikuti buku tamu kertas yang dipakai dinas. Semuanya ada, dan cetakan memakai urutan ini persis.

| No | Kolom buku tamu | Isian di SSK | Asal nilai |
| --- | --- | --- | --- |
| 1 | No. | `daily_number` | Nomor urut per titik per hari, dari server |
| 2 | Hari/Tanggal | `visit_date` | Jam server, zona waktu tenant |
| 3 | Waktu Datang | `arrived_at` | Jam server saat disimpan |
| 4 | Nama Tamu | `guest_name` | Wajib |
| 5 | Instansi/Asal | `origin_institution` | Wajib |
| 6 | Jabatan | `position_title` | Diisi bila ada; warga umum boleh kosong |
| 7 | Nomor HP/WA | `phone_e164` | Wajib, nomor seluler Indonesia; disamarkan di daftar |
| 8 | Keperluan/Kegiatan | `purpose_category` dan `purpose_text` | Jenis dari daftar, uraian wajib |
| 9 | Pejabat/Pegawai yang Dituju | `host_tenant_user_id` atau `host_text` | Petugas memilih pegawai; tamu menulis teks |
| 10 | Waktu Pulang | `departed_at` | Tombol Pulang (petugas) atau Saya sudah pulang (tamu) |
| 11 | Tanda Tangan | `awcms_ssk_guest_signatures` | Digores di layar; wajib bila titik mengaturnya |

Isian tambahan, karena dibutuhkan untuk mengelola kunjungan:

- **Foto tamu.** Wajib di setiap kunjungan, di kedua saluran. Bukan kolom buku kertas dan tidak tercetak. Rinciannya di subbagian berikut.
- **Unit yang dikunjungi.** Bawaan unit titik; boleh unit di bawahnya, misalnya bidang di bawah dinas.
- **Jenis keperluan.** Koordinasi atau rapat, layanan administrasi, antar surat atau barang, kunjungan kerja atau monitoring, konsultasi, lainnya. Dipakai rekap.
- **Jumlah orang** dan **jenis identitas yang diperlihatkan**, masing-masing hanya bila titik menyalakannya. Nomor identitas tidak pernah diminta.
- **Saluran** (petugas atau QR), **status** (di lokasi, selesai, pulang tidak tercatat, dibatalkan), dan **versi pemberitahuan privasi** yang disetujui.

### Foto tamu

Keputusan pemilik 17 Desember 2026 (OD-23, bagian foto): foto tamu dipakai dan **wajib untuk setiap kunjungan**. Ia bukan kolom buku kertas, jadi tidak ikut tercetak.

- **Siapa memotret.** Di saluran petugas, petugas memotret tamu di meja dengan perangkat titik itu. Di saluran QR, tamu memotret dirinya sendiri dengan kamera ponselnya.
- **Tanpa foto tidak ada catatan.** Kunjungan tanpa foto tidak tersimpan, dan nomor urut tidak terpakai. Tidak ada tombol "lewati foto" dan titik tidak dapat mematikan kewajiban ini.
- **Akibat bagi tamu.** Tamu yang menolak difoto tidak dapat dicatat di SSK. Tamu QR yang tidak dapat atau tidak mau memberi akses kamera tidak dapat mengirim formulir dan diarahkan menemui petugas, dan petugas pun tidak dapat mencatatnya tanpa foto. Setiap titik harus punya perangkat berkamera untuk saluran petugas. Jalur pengganti bagi tamu yang menolak, misalnya buku kertas tetap dipakai berdampingan, **belum diputuskan** dan menjadi poin terbuka untuk pemilik dan bagian hukum.
- **Siapa melihat.** Petugas buku tamu di titiknya, auditor, dan **pegawai yang dituju** pada kunjungan itu. Pejabat unit dan admin lembaga tidak. Foto tidak pernah ada di daftar, rekap, cetakan bawaan, ekspor, atau isi pemberitahuan; yang tampil hanya penanda Ada foto. Setiap pembukaan foto dicatat di jejak audit, seperti pembukaan kontak.
- **Dipakai untuk apa.** Hanya sebagai catatan visual siapa yang datang pada kunjungan itu, dilihat oleh orang yang berhak, bukan dicocokkan oleh mesin. SSK tidak melakukan pengenalan atau pencocokan wajah dan tidak menyimpan templat wajah. Lihat DPIA-003 tentang status foto wajah menurut UU 27/2022.
- **Disimpan sebagai berkas privat** di `awcms_ssk_guest_photos`, terpisah dari baris kunjungan, dengan alamat unduh berumur singkat. Foto tidak dikoreksi; foto yang salah orang berarti kunjungan dibatalkan dan dicatat ulang.
- **Dihapus lebih dulu** daripada nomor HP dan tanda tangan, yang dihapus lebih dulu daripada baris kunjungan. Jumlah harinya (ditetapkan pemilik; belum ditetapkan), mengikuti OD-22 dan OD-09.

## 2. Semua tingkat organisasi

Titik buku tamu menempel pada satu unit dari [katalog organisasi](katalog/organisasi.md). Tidak ada jenis unit yang dikecualikan.

| Tingkat | Contoh titik | Diatur oleh |
| --- | --- | --- |
| Dinas | Lobi dinas, ruang sekretariat, ruang bidang | Admin lembaga dinas |
| Puskesmas | Pendaftaran tamu puskesmas, ruang tata usaha, pustu, poskesdes | Admin lembaga puskesmas itu |
| Rumah sakit | Meja informasi kantor manajemen | Admin lembaga rumah sakit itu |
| UPTD lain | Instalasi farmasi, laboratorium kesehatan | Admin lembaga UPTD itu |

Satu unit boleh punya beberapa titik. Lembaga titik diturunkan dari unitnya, sehingga admin puskesmas tidak dapat membuat titik di unit dinas, dan petugas hanya melihat titik di unitnya.

## 3. Peran

| Peran | Yang dikerjakan di buku tamu |
| --- | --- |
| Petugas buku tamu (baru) | Mencatat tamu dan memotretnya di meja, mencatat pulang, mengoreksi dan membatalkan dengan alasan, melihat nomor HP utuh, tanda tangan, dan foto, mencetak |
| Pegawai | Melihat tamu yang menuju dirinya dan membuka fotonya, tanpa nomor HP dan tanda tangan |
| Pejabat | Melihat kunjungan dan rekap unitnya |
| Admin lembaga | Membuat titik; mengatur QR, kata sandi, jam, dan isian; mengganti QR; mencetak tanpa kontak |
| Auditor | Membaca semua, termasuk kontak dan foto, tanpa mengubah dan tanpa mengekspor |
| Tamu lewat QR (baru) | Mengisi satu kunjungan termasuk memotret dirinya, dan menandai dirinya pulang; bukan akun |
| Mitra wilayah | Tidak ada akses |

Rincian izin ada di [matriks akses](katalog/akses.md); foto punya izin sendiri, `ssk.guest_photos.read`, terpisah dari `ssk.guest_contacts.read` (nomor HP dan tanda tangan). Dua pemisahan tugas baru: SOD-10 (sesi tamu tidak membawa peran lain) dan SOD-11 (pengatur titik bukan petugas pencatat di titik itu).

## 4. Kode QR dan kata sandi titik

```mermaid
flowchart TD
    Scan[Tamu memindai kode QR] --> Known{Kode dikenal?}
    Known -->|tidak atau sudah diganti| Unknown[Kode tidak dikenal<br/>temui petugas]
    Known -->|ya| Open{Titik aktif, QR menyala,<br/>dalam jam pengisian?}
    Open -->|tidak| Closed[Pengisian mandiri ditutup<br/>temui petugas]
    Open -->|ya| Pass{Kata sandi titik<br/>menyala?}
    Pass -->|tidak| Form[Formulir tamu]
    Pass -->|ya| Ask[Masukkan kata sandi]
    Ask -->|cocok| Form
    Ask -->|salah| Ask
    Ask -->|terlalu sering salah| Locked[Dikunci sementara<br/>temui petugas]
    Form --> Receipt[Tanda terima bernomor<br/>tombol Saya sudah pulang]
```

Diagram menunjukkan bahwa tamu hanya sampai ke formulir bila kodenya berlaku, titiknya buka, dan, bila menyala, kata sandinya cocok.

Kode QR berisi alamat isian titik itu, yaitu `/tamu/<token>` pada alamat produk. Token ikut berganti saat QR diganti, sehingga kode lama tidak lagi menuju buku tamu. Alamat isian di produksi adalah `https://ssk.dinkes.top/tamu/<token>`, dan di staging `https://ssk-staging.dinkes.top/tamu/<token>` (instruksi pemilik, 17 Desember 2026). Prototipe menampilkan kode QR yang dapat dipindai dan berisi alamat produksi dengan token contoh; prototipe tidak terhubung ke server, jadi memindainya belum membuka buku tamu.

Pengaturan per titik, semuanya di layar UI-22:

- **Pengisian mandiri lewat QR:** menyala atau mati. Saat mati, kode QR tetap dicetak tetapi tamu diarahkan ke petugas.
- **Kata sandi titik:** menyala atau mati. Saat menyala, admin menulis kata sandi baru; layar hanya menyebut kapan kata sandi terakhir diatur, tidak pernah isinya. Saat dimatikan, hash lama dihapus.
- **Jam pengisian mandiri:** dari dan sampai, opsional. Jam tutup juga saat kunjungan yang belum pulang ditandai pulang tidak tercatat.
- **Ganti QR:** membuat kode baru, perlu alasan dan verifikasi ulang, dan langsung mematikan kode lama. Poster harus dicetak ulang. Dipakai bila foto poster tersebar.
- **Tanda tangan wajib**, **tanyakan jenis identitas**, **tanyakan jumlah orang**, dan **beri tahu pegawai yang dituju**.

Kapan kata sandi dinyalakan adalah pilihan admin per titik. Saran: nyalakan di titik yang posternya terlihat dari luar gedung, dan ganti kata sandinya secara berkala; matikan di ruang dalam yang hanya dicapai setelah melewati petugas. Batas percobaan, masa sesi tamu, dan jadwal penggantian kata sandi (ditetapkan pemilik; belum ditetapkan, OD-23). Prototipe memakai lima percobaan sebagai nilai simulasi.

Foto tamu bukan pengaturan titik: ia wajib di setiap titik dan tidak dapat dimatikan.

Aturan lengkap: [ALG-012](algoritma.md). Ancaman dan mitigasi: THR-024 sampai THR-028 di [threat-model.md](threat-model.md).

## 5. Data pribadi

Buku tamu memproses data pribadi orang di luar dinas: nama, jabatan, nomor HP, tanda tangan, dan foto wajah. Rinciannya di [dpia.md](dpia.md) bagian 13.

- **Pemberitahuan privasi** tampil di formulir dan wajib disetujui. Versinya disimpan bersama kunjungan.
- **Nomor HP disamarkan** di setiap daftar, rekap, cetakan bawaan, dan pemberitahuan. Nomor utuh dan tanda tangan hanya lewat operasi kontak, untuk petugas dan auditor, dan setiap pembukaan dicatat di jejak audit.
- **Foto tamu** hanya lewat operasi foto, untuk petugas, auditor, dan pegawai yang dituju; tidak pernah di daftar, rekap, cetakan bawaan, ekspor, atau pemberitahuan; setiap pembukaan dicatat di jejak audit. Pemberitahuan privasi menyebut foto dan siapa yang melihatnya. Foto bisa menjadi data pribadi spesifik (biometrik) bila dipakai untuk pengenalan unik; SSK tidak melakukannya (DPIA-003).
- **Tamu tidak melihat daftar pegawai** dan tidak melihat isian tamu lain.
- **Ekspor** perlu verifikasi ulang. Bawaannya tanpa kontak.
- **Retensi** (ditetapkan pemilik; belum ditetapkan, OD-22). Urutannya sudah diputuskan: foto dihapus lebih dulu daripada nomor HP dan tanda tangan, yang dihapus lebih dulu daripada baris kunjungan; jumlah hari foto (ditetapkan pemilik; belum ditetapkan, OD-22 dan OD-09). Penghapusan otomatis mati sampai diputuskan.

## 6. Keputusan terbuka untuk slice ini

OD-21 sampai OD-24 untuk slice ini dicatat di [keputusan-terbuka.md](keputusan-terbuka.md). OD-21 dan OD-24 sudah diputuskan; OD-22 dan OD-23 masih terbuka sebagian. Untuk bagian yang terbuka, dokumen ini memakai usulannya:

- OD-21: diputuskan 17 Desember 2026, sesuai usulan: Dinas Kesehatan sebagai pengendali, dasar pelaksanaan tugas dan kewenangan, nomor HP wajib. Isi pemberitahuan privasi masih diperiksa bagian hukum.
- OD-22: masa simpan baris kunjungan, nomor HP, tanda tangan, dan foto (urutan hapus sudah diputuskan; angkanya belum).
- OD-23: foto tamu sudah diputuskan (dipakai, wajib, di kedua saluran). Yang masih terbuka: batas percobaan kata sandi, masa sesi tamu, dan jadwal ganti kata sandi.
- OD-24: diputuskan 17 Desember 2026, sesuai usulan: petugas, termasuk satpam yang bukan ASN, ditunjuk admin lembaga per titik dengan akun bertanggal akhir.

## 7. Kebutuhan dan layar

| Kebutuhan | Judul | Layar |
| --- | --- | --- |
| REQ-064 | Titik buku tamu di setiap unit | UI-22 |
| REQ-065 | Petugas mencatat tamu | UI-20, UI-21 |
| REQ-066 | Waktu pulang | UI-20, UI-23 |
| REQ-067 | Mengisi sendiri lewat kode QR | UI-22, UI-23 |
| REQ-068 | Kata sandi titik dapat diaktifkan atau dimatikan | UI-22, UI-23 |
| REQ-069 | Tanda tangan tamu | UI-21, UI-23 |
| REQ-070 | Pegawai yang dituju mengetahui tamunya | UI-20 |
| REQ-071 | Rekap dan cetak buku tamu | UI-24 |
| REQ-072 | Data pribadi tamu seperlunya | UI-20, UI-21, UI-23 |
| REQ-073 | Koreksi dan pembatalan beralasan | UI-21 |
| REQ-074 | Foto tamu wajib untuk setiap kunjungan | UI-21, UI-23 |
| REQ-075 | Foto tamu hanya terlihat oleh yang berkepentingan dan pembukaannya tercatat | UI-01, UI-21 |
| REQ-076 | Foto tamu dihapus lebih dulu daripada data kunjungan lain | UI-21 |

Skenario uji ada di [katalog kebutuhan](katalog/kebutuhan.md) bagian CAP-15; operasi API di [katalog API](katalog/api.md), tag Buku tamu. Di prototipe, jalurnya `#/buku-tamu`, `#/titik-tamu`, `#/rekap-tamu`, dan `#/tamu/<token>` ([README prototipe](../../design/prototype/README.md)).

## Changelog

### 2026-12-22 - v0.2.1

- Bagian 6: kalimat pembuka tidak lagi menyebut keempat baris belum diputuskan; OD-21 dan OD-24 sudah diputuskan 17 Desember 2026.

### 2026-12-17 - v0.2.0

- Foto tamu dipakai dan wajib di kedua saluran (petugas memotret di meja, tamu QR memotret dirinya), dilihat petugas, auditor, dan pegawai yang dituju, dihapus lebih dulu daripada nomor HP dan tanda tangan (keputusan pemilik, OD-23 bagian foto). Bagian 1, 3, 4, 5, 6, dan 7 diperbarui; REQ-074 sampai REQ-076 dan THR-028. Angka masa simpan dan jalur pengganti bagi tamu yang menolak difoto belum diputuskan.
- OD-21 dan OD-24 diputuskan pemilik, sesuai usulan.

### 2026-12-17 - v0.1.3

- Bagian 4: alamat isian titik memakai `ssk.dinkes.top` (produksi) dan `ssk-staging.dinkes.top` (staging), instruksi pemilik 17 Desember 2026. DNS dan deploy belum ada.

### 2026-12-17 - v0.1.2

- Bagian 6: OD-21 sampai OD-24 dipindahkan ke [keputusan-terbuka.md](keputusan-terbuka.md); di sini tinggal ringkasannya.

### 2026-12-17 - v0.1.1

- Bagian 4 menyebut bahwa kode QR berisi alamat isian titik (`/tamu/<token>`); prototipe sekarang menampilkan kode QR yang dapat dipindai.

### 2026-12-15 - v0.1.0

- Versi awal.
