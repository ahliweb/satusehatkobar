# ADR-SSK-0010: Struktur organisasi sebagai data yang diperiksa

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

Di bawah dinas ada puskesmas, pustu, poskesdes, rumah sakit pratama, instalasi farmasi, dan laboratorium kesehatan. Susunannya berasal dari peraturan yang berbeda dan berubah: Permenkes 19/2024 sudah mengganti susunan puskesmas, dan struktur dua UPTD belum ditemukan naskahnya.

## Pilihan

- **A. Jenis unit tetap, alur sebagai data**: jenis dan induk yang sah berasal dari satu berkas spesifikasi; penyetuju per tingkat disimpan di kebijakan berversi.
- **B. Semua bebas**: admin membuat jenis unit dan hierarki apa pun.
- **C. Semua di kode**: alur setiap jenis unit ditulis sebagai cabang program.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Hierarki terjaga, alur lentur | Paling lentur; mudah salah susun | Paling ketat; lambat berubah |
| Keamanan | Cakupan data mengikuti hierarki yang sah | Salah induk membuka data | Terjaga |
| Performa | Setara | Setara | Setara |
| Kemudahan perawatan | Jenis baru perlu rilis kecil | Tanpa rilis | Setiap perubahan perlu rilis |
| Skalabilitas | Kabupaten lain memakai jenis yang sama | Setara | Satu kabupaten saja |
| Aksesibilitas | Tidak relevan | Tidak relevan | Tidak relevan |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Pilihan induk yang pendek dan benar | Formulir panjang | Tanpa layar |
| Kompatibilitas | Melapisi `awcms_offices` | Setara A | Setara A |
| Kompleksitas operasional | Rendah | Tinggi, perlu pelatihan | Rendah |
| Jangka panjang | Perubahan aturan = versi alur baru | Utang data | Utang kode |

## Keputusan

Pilihan A. Sumbernya `docs/ssk/spec/organization.yaml`, dan pemeriksa menolak kontrak yang daftar jenisnya berbeda.

## Akibat

Jenis unit yang belum dikenal, misalnya bentuk lain di tingkat desa, memerlukan perubahan spesifikasi. Baris berstatus usulan harus dikonfirmasi pemilik sebelum Gerbang 9 (OD-02, OD-14, OD-15).
