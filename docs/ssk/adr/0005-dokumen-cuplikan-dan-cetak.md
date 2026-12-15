# ADR-SSK-0005: Dokumen sebagai cuplikan, cetak, dan pindaian

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

ST harus dapat ditandatangani sejak slice pertama. Tanda tangan elektronik tersertifikasi memerlukan kerja sama dan integrasi yang belum ada. `media_library` belum menerima PDF, dan menjalankan peramban di server produksi memperbesar permukaan serangan.

## Pilihan

- **A. Cuplikan, tampilan cetak HTML, lalu unggah pindaian.**
- **B. PDF dibuat server** dengan peramban tanpa layar.
- **C. Menunggu TTE.**

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Sederhana; ada langkah manual | Berkas seragam; runtime berat | Paling lengkap; belum dapat dimulai |
| Keamanan | Permukaan kecil | Peramban di server | Terkuat untuk keaslian |
| Performa | Ringan | Memori besar per dokumen | Bergantung penyedia |
| Kemudahan perawatan | CSS cetak | Pembaruan peramban | Kontrak pihak ketiga |
| Skalabilitas | Baik | Perlu antrean | Bergantung penyedia |
| Aksesibilitas | HTML terbaca alat bantu | PDF perlu tag | PDF perlu tag |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Operator mencetak dan memindai | Unduh lalu cetak | Tanpa kertas |
| Kompatibilitas | Setiap peramban | Setiap peramban | Perlu akun TTE |
| Kompleksitas operasional | Rendah | Sedang | Tinggi |
| Jangka panjang | Cuplikan tetap dipakai TTE | Tetap dapat ditambah | Slice E2 |

## Keputusan

Pilihan A. Cuplikan dan sidik jarinya menjadi sumber. PDF server dan TTE ditambahkan di atasnya pada slice E2 tanpa mengubah data ([ADR-SSK-0011](0011-tte-lewat-esign-client-service.md), [ADR-SSK-0013](0013-pdf-tanpa-peramban-di-server.md)).

## Akibat

- SSK tidak menyatakan cetakan sebagai dokumen elektronik bertanda tangan sah.
- Bentuknya mengikuti Perbup 7/2025 dan dipetakan di [naskah-cetak.md](../naskah-cetak.md). Perubahan peraturan menjadi versi templat baru.
- Pindaian disimpan privat dan dipindai sebelum dapat diunduh.
- Penyimpanan privat di `media_library` dibuat untuk gambar; dukungan PDF dirancang pada issue S1/20.
