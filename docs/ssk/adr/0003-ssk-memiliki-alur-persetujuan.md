# ADR-SSK-0003: SSK memiliki alur persetujuannya

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

AWCMS punya modul `workflow_approval`. Penerima tugasnya ditulis sebagai ID pengguna di definisi alur, dan keputusannya hanya setuju atau tolak. ST memerlukan pejabat menurut unit dan tanggal, pengembalian untuk diperbaiki, dan putaran ulang.

## Pilihan

- **A. Alur milik modul `ssk`**, dengan kebijakan, register pejabat, putaran, dan buku keputusan.
- **B. Memakai `workflow_approval`** dengan definisi baru setiap pejabat berganti.
- **C. Memperluas `workflow_approval` di hulu.**

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Tepat guna; kode sendiri | Tanpa kode alur; tidak mendukung pengembalian | Berguna bagi semua; lama |
| Keamanan | Pemisahan tugas dijaga trigger | Ditambah di luar modul, mudah terlewat | Dapat setara A |
| Performa | Setara | Setara | Setara |
| Kemudahan perawatan | Satu modul | Definisi berlipat setiap mutasi | Bergantung jadwal hulu |
| Skalabilitas | Per unit dan tanggal | Definisi bertambah per unit | Setara A |
| Aksesibilitas | Layar sendiri, pola admin | Layar umum | Layar umum |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Tinjauan memuat konteks ST | Pejabat berpindah layar | Perlu penyesuaian |
| Kompatibilitas | Tidak mengubah hulu | Tidak mengubah hulu | Mengubah kontrak hulu |
| Kompleksitas operasional | Rendah | Tinggi saat mutasi | Sedang |
| Jangka panjang | Dapat diusulkan ke hulu | Utang definisi | Terbaik bila hulu menerima |

## Keputusan

Pilihan A, dengan peristiwa domain yang umum supaya pola ini dapat diusulkan ke hulu setelah terbukti.

## Akibat

SSK bertanggung jawab atas uji konkurensi dan pemisahan tugasnya sendiri.
