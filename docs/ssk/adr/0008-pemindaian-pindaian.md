# ADR-SSK-0008: Pemindaian berkas unggahan

- Status: Diterima (pemilik, 2026-12-21, OD-26: pilihan A)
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

## Rancangan adaptor (2026-12-22)

- Adaptor `clamd` memenuhi port `SskFileScanner` dan memakai soket jaringan internal dengan perintah `INSTREAM`; `clamd` tidak dibuka ke jaringan publik.
- Alamat diambil dari variabel lingkungan `SSK_CLAMD_*`. Tanpa alamat, tidak tersambung, waktu habis, atau jawaban yang tidak dikenal: berkas tetap ditahan, tidak pernah dianggap bersih.
- Batas ukuran `StreamMaxLength` di `clamd` harus tidak lebih kecil daripada batas unggah SSK; bila terlampaui, berkas ditahan.
- `clamd` dipasang dengan `AlertExceedsMax yes`, dan hasil "batas terlampaui" dipetakan menjadi tertahan, bukan `infected` dan bukan bersih. Nilai bawaan versi yang dipakai diperiksa ke dokumentasi resmi sebelum pemasangan (belum diverifikasi).
- Basis data tanda tangan yang terlalu tua membuat berkas ditahan; ambangnya `(ditetapkan pemilik; belum ditetapkan)`.
- Soket `clamd` tidak berautentikasi: ia berada di jaringan khusus pekerjaan dan `clamd`, bukan jaringan bersama.
- Berkas tertahan tidak boleh menghentikan antrean: pemindai membedakan gagal global dari gagal per berkas dan melewati yang tertahan. Uji: 50 berkas tertahan ditambah satu sehat tetap selesai.
- Penjadwalan `ssk:files:scan` masih manual dan menjadi langkah lanjutan.
- Uji memakai server tiruan dan berkas uji EICAR, bukan malware nyata, termasuk batas terlampaui dan basis data usang.
- Batas memori kontainer ditetapkan dan diukur sebelum pemasangan; nilainya `(ditetapkan pemilik; belum ditetapkan)`.
