# ADR-SSK-0008: Pemindaian berkas unggahan

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

THR-011 menuntut pindaian tidak dapat diunduh sebelum diperiksa. Platform tidak memiliki pemindai. Pindaian berisi nama, NIP, dan tanda tangan.

## Pilihan

- **A. `clamd` di server sendiri**, dipanggil pekerja terjadwal.
- **B. Hanya memeriksa struktur PDF** dan menolak skrip atau berkas tersemat.
- **C. Layanan pemindai pihak ketiga.**

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Teruji; boros memori | Ringan; tidak mengenal malware | Tanpa server; data keluar |
| Keamanan | Mengenal ancaman yang diketahui | Mengurangi jenis serangan | Bergantung penyedia |
| Performa | Detik per berkas, di latar | Milidetik | Bergantung jaringan |
| Kemudahan perawatan | Pembaruan tanda tangan harian | Pengurai PDF dirawat sendiri | Kontrak |
| Skalabilitas | Dapat dipindah server | Baik | Baik |
| Aksesibilitas | Tidak relevan | Tidak relevan | Tidak relevan |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Status "sedang diperiksa" | Langsung selesai | Status "sedang diperiksa" |
| Kompatibilitas | Kontainer resmi tersedia | Di dalam aplikasi | Perlu jalur keluar |
| Kompleksitas operasional | Satu kontainer tambahan | Rendah | Rendah |
| Jangka panjang | Dipakai unggahan slice S2 | Tidak cukup untuk S2 | Biaya per berkas |

[Dokumentasi ClamAV](https://docs.clamav.net/manual/Installing/Docker.html) menyarankan RAM sedikitnya 3 GiB, lebih baik 4 GiB.

## Keputusan

Pilihan A, ditambah pemeriksaan awal dari B: tipe dari isi berkas, dan penolakan PDF yang memuat skrip atau berkas tersemat. Pilihan C ditolak karena mengirim data pribadi pegawai ke pihak ketiga.

## Akibat

- Server membutuhkan sekitar 4 GB memori tambahan.
- Bila pemindai mati, berkas menunggu. Tidak ada yang lolos tanpa diperiksa.
- Dokumen menjadi `signed` setelah pindaian bersih, bukan saat diunggah.
