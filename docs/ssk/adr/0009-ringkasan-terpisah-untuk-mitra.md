# ADR-SSK-0009: Ringkasan terpisah untuk mitra wilayah

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

Pemangku kepentingan dari pusat sampai RT perlu mengetahui kegiatan di wilayahnya tanpa akses publik. Agenda internal dapat memuat hal yang tidak boleh keluar, misalnya penyelidikan kasus di satu RT.

## Pilihan

- **A. Ringkasan terpisah**: pejabat unit menulis judul dan catatan untuk pihak luar, disimpan di tabel sendiri dan dijawab rute sendiri.
- **B. Agenda yang sama dengan samaran**: mitra memanggil rute agenda, server membuang kolom tertentu.
- **C. Halaman publik** di situs tanpa akun.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Aman sejak awal; perlu satu langkah tambahan | Tanpa langkah tambahan; mudah bocor | Paling mudah dibuka; semua orang membaca |
| Keamanan | Kolom baru tidak ikut keluar | Setiap kolom baru harus diingat | Tidak ada kendali pembaca |
| Performa | Dua tabel kecil | Setara | Dapat di-cache |
| Kemudahan perawatan | Satu bentuk data luar | Daftar samaran tersebar | Sederhana |
| Skalabilitas | Cukup untuk seluruh RT | Setara | Terbaik |
| Aksesibilitas | Layar sederhana untuk ponsel | Mengikuti layar internal | Terbaik |
| Dampak SEO | Tidak relevan, tidak diindeks | Tidak relevan | Terindeks, tidak diinginkan |
| Implikasi UI/UX | Bahasa untuk warga | Istilah internal terbawa | Bahasa untuk warga |
| Kompatibilitas | Aditif | Mengubah rute internal | Memakai `apps/storefront` |
| Kompleksitas operasional | Akun perlu dikelola | Akun perlu dikelola | Tanpa akun |
| Jangka panjang | Dapat menjadi sumber publikasi S5 | Utang samaran | Bertentangan dengan permintaan non-publik |

## Keputusan

Pilihan A. Pilihan C tidak memenuhi syarat non-publik dan tetap terbuka untuk slice S5.

## Akibat

Pejabat unit memikul satu keputusan lagi per kegiatan. Bila ternyata jarang dilakukan, yang diperbaiki adalah kemudahannya, bukan dengan membagikan otomatis. Batas sebelum dibangun: OD-13.
