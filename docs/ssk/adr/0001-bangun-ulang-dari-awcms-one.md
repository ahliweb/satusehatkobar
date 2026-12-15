# ADR-SSK-0001: Bangun ulang dari template awcms-one

- Status: Diterima oleh pemilik (lokasi, cakupan, dan slice pertama dipilih 15 Desember 2026)
- Tanggal: 2026-12-15

## Konteks

Rancangan lama berdiri di atas AWCMS-Micro, yang memakai Cloudflare Worker dan D1. SSK membutuhkan transaksi yang mengunci nomor surat, pemisahan data per unit di database, dan pekerja terjadwal.

## Pilihan

- **A. Template awcms-one** dengan riwayat lengkap, di repo yang sama.
- **B. Meneruskan AWCMS-Micro.**
- **C. Repo baru** dari template tanpa riwayat.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Fondasi matang; riwayat besar | Sedikit perubahan; fondasi kurang cocok | Bersih; hubungan dengan hulu hilang |
| Keamanan | RLS di database | Penyaringan hanya di aplikasi | Sama dengan A |
| Performa | Memadai untuk skala usulan | Memadai | Sama dengan A |
| Kemudahan perawatan | Pembaruan hulu lewat subtree | Menyimpang dari keluarga AWCMS | Pembaruan hulu disalin manual |
| Skalabilitas | PostgreSQL | Batas D1 | Sama dengan A |
| Aksesibilitas | Komponen admin sudah diuji axe | Dibangun lagi | Sama dengan A |
| Dampak SEO | Situs publik statis | Setara | Sama dengan A |
| Implikasi UI/UX | Pola admin siap pakai | Dibangun lagi | Sama dengan A |
| Kompatibilitas | Data lama tidak dimigrasi; belum ada data nyata | Penuh | Sama dengan A |
| Kompleksitas operasional | Server dan PostgreSQL dikelola sendiri | Lebih ringan | Sama dengan A |
| Jangka panjang | Mengikuti fondasi yang aktif | Terpisah sendiri | Perbaikan hulu mudah tertinggal |

## Keputusan

Pilihan A. Pohon lama dihapus dalam satu commit, lalu riwayat template digabung. Hanya konsepnya yang diambil ([asal-konsep.md](../asal-konsep.md)).

## Akibat

- Repo bertambah besar karena membawa riwayat `awcms` dan `awcms-one`.
- Pull request ini dan setiap sinkronisasi hulu wajib digabung dengan merge commit.
- Modul yang tidak dipakai ikut terbawa dan harus dinonaktifkan per tenant sebelum deployment.
- Pengelola harus menyediakan server, PostgreSQL, cadangan, dan latihan pemulihan.
