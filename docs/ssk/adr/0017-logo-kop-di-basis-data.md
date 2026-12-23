# ADR-SSK-0017: Logo kop surat disimpan di basis data

- Status: Diterima (pemilik, 2026-12-23: pilihan A)
- Tanggal: 2026-12-23
- Melaksanakan: OD-30 (pemilik, 2026-12-23)

## Konteks

OD-30 memutuskan logo daerah dan logo UPTD diunggah ke aplikasi dan tercetak pada kop ST dan SPD (#251). Jumlahnya sedikit: satu logo daerah dan satu logo per UPTD, jarang diganti. Logo bukan rahasia, tetapi surat yang sudah terbit harus tetap dapat dicetak dengan logo yang berlaku saat terbit.

Kolom `awcms_ssk_units.logo_media_id` sudah ada sejak migrasi pertama untuk logo dari pustaka media platform. Kolom itu tidak pernah diisi, dan logo daerah tidak punya tempat di sana.

## Pilihan

- **A. Baris di basis data SSK.** Gambarnya kolom `bytea` pada tabel sendiri.
- **B. Penyimpanan objek privat** di balik `SskFileStore`, seperti pindaian ([ADR-SSK-0015](0015-penyimpanan-objek-privat.md)).
- **C. Pustaka media platform**, lewat `logo_media_id`.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Tidak menunggu apa pun; basis data membesar sedikit | Berkas terpisah dari data; menunggu bucket yang belum ada | Sudah ada layarnya; menunggu setelan media yang belum ada |
| Keamanan | RLS yang sama dengan data lain | Kunci dan bucket sendiri | Berkasnya publik; siapa pun yang mengelola media dapat menggantinya |
| Performa | Paling besar 1 MiB per gambar, dibaca saat mencetak | Satu panggilan jaringan saat mencetak | Sama dengan B |
| Kemudahan perawatan | Satu tabel, tanpa pembersihan berkas yatim | Penyisipan dua tahap dan berkas yatim | Bergantung aturan hapus modul lain |
| Skalabilitas | Cukup untuk puluhan logo; tidak untuk berkas besar | Baik | Baik |
| Aksesibilitas | Tidak relevan | Tidak relevan | Tidak relevan |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| UI/UX | Logo tampil begitu disimpan | Sama, selama bucket hidup | Admin memilih dari pustaka yang bercampur |
| Kompatibilitas | PostgreSQL saja | S3 API | Setelan R2 platform |
| Kompleksitas operasional | Ikut cadangan basis data | Bucket dan cadangannya sendiri | Sama dengan B |
| Jangka panjang | Dapat dipindah: barisnya berisi gambar dan sidiknya | Tempat yang tepat bila gambarnya banyak | Surat lama rusak bila media dihapus |

## Keputusan

Pilihan A, di tabel `awcms_ssk_logos`.

- Sebuah baris tidak pernah diubah dan tidak pernah dihapus. Mengganti logo menonaktifkan baris lama dan menambah baris baru.
- Surat yang terbit membawa id dan sidik jari SHA-256 logonya di cuplikan, bukan gambarnya. Sidik jari surat dengan begitu ikut mencakup logonya.
- Cetakan memuat gambar di dalam halamannya sendiri (`data:`). Halaman cetak tidak meminta berkas kedua, jadi tidak ada cetakan tanpa logo karena gambarnya belum selesai dimuat.
- Yang diterima hanya PNG dan JPEG, menurut isinya, paling besar 1 MiB dan 4000 piksel per sisi (batas teknis). SVG tidak diterima karena dapat memuat skrip.
- `awcms_ssk_units.logo_media_id` dibiarkan kosong dan tidak dipakai. Menghapusnya mengubah bentuk ekspor keluar yang sudah ada tanpa manfaat bagi pengguna.

## Akibat

- Tidak ada langkah pemasangan baru selain migrasi. Logo ikut cadangan basis data dan ekspor keluar.
- Berkas resminya disediakan dinas dan diunggah admin lembaga. Tidak ada logo di repositori ini, juga tidak sebagai contoh; uji memakai gambar buatan.
- Bila kelak SSK menyimpan banyak gambar, tempatnya penyimpanan objek, bukan tabel ini.
