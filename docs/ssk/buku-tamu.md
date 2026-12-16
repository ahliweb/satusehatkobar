# Buku tamu

## Metadata

- Version: `v0.1.1`
- Last updated: `2026-12-17`
- Changeset: `Kode QR titik buku tamu berisi alamat isian titik (/tamu/<token>) dan di prototipe dapat dipindai. Sebelumnya: rancangan modul buku tamu (slice T1) untuk semua tingkat organisasi, dengan pengisian mandiri lewat kode QR dan kata sandi titik yang dapat diaktifkan atau dimatikan.`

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

- **Unit yang dikunjungi.** Bawaan unit titik; boleh unit di bawahnya, misalnya bidang di bawah dinas.
- **Jenis keperluan.** Koordinasi atau rapat, layanan administrasi, antar surat atau barang, kunjungan kerja atau monitoring, konsultasi, lainnya. Dipakai rekap.
- **Jumlah orang** dan **jenis identitas yang diperlihatkan**, masing-masing hanya bila titik menyalakannya. Nomor identitas tidak pernah diminta.
- **Saluran** (petugas atau QR), **status** (di lokasi, selesai, pulang tidak tercatat, dibatalkan), dan **versi pemberitahuan privasi** yang disetujui.

Foto tamu tidak dikumpulkan. Itu data biometrik bila dipakai untuk mengenali wajah, dan tidak diperlukan untuk buku tamu (OD-23).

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
| Petugas buku tamu (baru) | Mencatat tamu, mencatat pulang, mengoreksi dan membatalkan dengan alasan, melihat nomor HP utuh dan tanda tangan, mencetak |
| Pegawai | Melihat tamu yang menuju dirinya, tanpa nomor HP dan tanda tangan |
| Pejabat | Melihat kunjungan dan rekap unitnya |
| Admin lembaga | Membuat titik; mengatur QR, kata sandi, jam, dan isian; mengganti QR; mencetak tanpa kontak |
| Auditor | Membaca semua, termasuk kontak, tanpa mengubah dan tanpa mengekspor |
| Tamu lewat QR (baru) | Mengisi satu kunjungan dan menandai dirinya pulang; bukan akun |
| Mitra wilayah | Tidak ada akses |

Rincian izin ada di [matriks akses](katalog/akses.md). Dua pemisahan tugas baru: SOD-10 (sesi tamu tidak membawa peran lain) dan SOD-11 (pengatur titik bukan petugas pencatat di titik itu).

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

Kode QR berisi alamat isian titik itu, yaitu `/tamu/<token>` pada alamat produk. Token ikut berganti saat QR diganti, sehingga kode lama tidak lagi menuju buku tamu. Prototipe menampilkan kode QR yang dapat dipindai dan berisi alamat contoh (`ssk.contoh.test`); alamat itu tidak terhubung ke server.

Pengaturan per titik, semuanya di layar UI-22:

- **Pengisian mandiri lewat QR:** menyala atau mati. Saat mati, kode QR tetap dicetak tetapi tamu diarahkan ke petugas.
- **Kata sandi titik:** menyala atau mati. Saat menyala, admin menulis kata sandi baru; layar hanya menyebut kapan kata sandi terakhir diatur, tidak pernah isinya. Saat dimatikan, hash lama dihapus.
- **Jam pengisian mandiri:** dari dan sampai, opsional. Jam tutup juga saat kunjungan yang belum pulang ditandai pulang tidak tercatat.
- **Ganti QR:** membuat kode baru, perlu alasan dan verifikasi ulang, dan langsung mematikan kode lama. Poster harus dicetak ulang. Dipakai bila foto poster tersebar.
- **Tanda tangan wajib**, **tanyakan jenis identitas**, **tanyakan jumlah orang**, dan **beri tahu pegawai yang dituju**.

Kapan kata sandi dinyalakan adalah pilihan admin per titik. Saran: nyalakan di titik yang posternya terlihat dari luar gedung, dan ganti kata sandinya secara berkala; matikan di ruang dalam yang hanya dicapai setelah melewati petugas. Batas percobaan, masa sesi tamu, dan jadwal penggantian kata sandi (ditetapkan pemilik; belum ditetapkan, OD-23). Prototipe memakai lima percobaan sebagai nilai simulasi.

Aturan lengkap: [ALG-012](algoritma.md). Ancaman dan mitigasi: THR-024 sampai THR-027 di [threat-model.md](threat-model.md).

## 5. Data pribadi

Buku tamu memproses data pribadi orang di luar dinas: nama, jabatan, nomor HP, dan tanda tangan. Rinciannya di [dpia.md](dpia.md) bagian 13.

- **Pemberitahuan privasi** tampil di formulir dan wajib disetujui. Versinya disimpan bersama kunjungan.
- **Nomor HP disamarkan** di setiap daftar, rekap, cetakan bawaan, dan pemberitahuan. Nomor utuh dan tanda tangan hanya lewat operasi kontak, untuk petugas dan auditor, dan setiap pembukaan dicatat di jejak audit.
- **Tamu tidak melihat daftar pegawai** dan tidak melihat isian tamu lain.
- **Ekspor** perlu verifikasi ulang. Bawaannya tanpa kontak.
- **Retensi** (ditetapkan pemilik; belum ditetapkan, OD-22). Penghapusan otomatis mati sampai diputuskan.

## 6. Keputusan terbuka untuk slice ini

Nomor berikut dipesan untuk buku tamu dan akan dipindahkan ke [keputusan-terbuka.md](keputusan-terbuka.md) setelah perubahan yang sedang berjalan pada berkas itu selesai, agar tidak bertabrakan.

| ID | Pertanyaan | Usulan | Menahan |
| --- | --- | --- | --- |
| OD-21 | Apa dasar pemrosesan data tamu, siapa pengendalinya, dan apa isi pemberitahuan privasinya? Apakah nomor HP wajib? | Dinas sebagai pengendali, sama dengan OD-10; dasar pelaksanaan tugas dan kewenangan; nomor HP wajib karena kolom buku tamu yang berlaku memuatnya. Diperiksa bagian hukum | Gerbang 9 slice T1 |
| OD-22 | Berapa lama baris kunjungan, nomor HP, dan tanda tangan disimpan? | Nomor HP dan tanda tangan dihapus lebih dulu daripada baris kunjungan; rekap angka tetap. Angkanya mengikuti jadwal retensi daerah (OD-09) | Gerbang 15 slice T1 |
| OD-23 | Berapa batas percobaan kata sandi, masa sesi tamu, dan jadwal ganti kata sandi? Apakah foto tamu dipakai? | Nilai ditetapkan pemilik setelah pilot; foto tidak dipakai | Gerbang 9 slice T1 |
| OD-24 | Siapa memegang peran petugas buku tamu di setiap titik, termasuk satpam yang bukan ASN? | Ditunjuk admin lembaga per titik, bertanggal akhir seperti akun lain | Gerbang 9 slice T1 |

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

Skenario uji ada di [katalog kebutuhan](katalog/kebutuhan.md) bagian CAP-15; operasi API di [katalog API](katalog/api.md), tag Buku tamu. Di prototipe, jalurnya `#/buku-tamu`, `#/titik-tamu`, `#/rekap-tamu`, dan `#/tamu/<token>` ([README prototipe](../../design/prototype/README.md)).

## Changelog

### 2026-12-17 - v0.1.1

- Bagian 4 menyebut bahwa kode QR berisi alamat isian titik (`/tamu/<token>`); prototipe sekarang menampilkan kode QR yang dapat dipindai.

### 2026-12-15 - v0.1.0

- Versi awal.
