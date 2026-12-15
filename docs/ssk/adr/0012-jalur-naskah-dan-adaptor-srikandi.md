# ADR-SSK-0012: Jalur naskah per lembaga dan adaptor SRIKANDI

- Status: Diterima untuk pembagian jalur dan pemberi nomor (OD-01, keputusan pemilik 2026-12-15). Menyalakan jalur TTE tetap menunggu OD-17
- Tanggal: 2026-12-15

## Konteks

SRIKANDI adalah aplikasi umum untuk naskah dan arsip. Spesifikasi antarmukanya tidak tersedia untuk umum, dan kesiapan tiap lembaga berbeda.

## Pilihan

- **A. Tiga jalur per lembaga**, dengan adaptor SRIKANDI `manual` lebih dulu dan `api` menyusul.
- **B. Menunggu antarmuka SRIKANDI** sebelum membangun apa pun.
- **C. Robot peramban** yang mengisi layar SRIKANDI.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Berjalan tanpa menunggu; tiga alur diuji | Satu alur; waktunya tidak pasti | Tanpa izin; rapuh |
| Keamanan | Tanpa kata sandi orang lain | Kredensial mesin | Menyimpan kata sandi operator |
| Performa | Salin beberapa menit per naskah | Otomatis | Lambat |
| Kemudahan perawatan | Port yang sama untuk kedua adaptor | Sederhana | Rusak setiap layar berubah |
| Skalabilitas | Manual cukup untuk puluhan per hari | Terbaik | Buruk |
| Aksesibilitas | Layar biasa | Tidak relevan | Tidak relevan |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Operator memakai dua aplikasi | Satu aplikasi | Tampak otomatis, sering gagal |
| Kompatibilitas | Tidak mengubah SRIKANDI | Bergantung ANRI | Melanggar kendali pemiliknya |
| Kompleksitas operasional | Antrean yang harus dikosongkan | Rendah | Tinggi |
| Jangka panjang | Berpindah ke `api` tanpa mengubah data | Tujuan akhir | Utang |

## Keputusan

Pilihan A. Jalur dibekukan pada dokumen saat terbit, sehingga penggantian jalur tidak mengubah naskah yang sedang berjalan.

## Akibat

Nomor dari SRIKANDI melewati buku nomor yang sama, dengan batasan unik yang sama. Antrean yang tidak dikosongkan menjadi tugas di Beranda operator.
