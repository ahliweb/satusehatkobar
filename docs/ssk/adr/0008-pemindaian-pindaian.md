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
- `clamd` dipasang dengan `AlertExceedsMax yes`, dan hasil "batas terlampaui" dipetakan menjadi tertahan, bukan `infected` dan bukan bersih. Bawaan versi yang dipakai adalah `no`: berkas yang hanya diperiksa sebagian dijawab bersih.
- Basis data tanda tangan yang terlalu tua membuat berkas ditahan; ambangnya 7 hari (keputusan pemilik 22 Desember 2026, OD-26).
- Soket `clamd` tidak berautentikasi: ia berada di jaringan khusus pekerjaan dan `clamd`, bukan jaringan bersama.
- Berkas tertahan tidak boleh menghentikan antrean: pemindai membedakan gagal global dari gagal per berkas dan melewati yang tertahan. Satu jalan menanyakan semua berkas yang menunggu, yang terbaru lebih dulu. Uji: 50 berkas tertahan ditambah satu sehat tetap selesai.
- Penjadwalan `ssk:files:scan` masih manual dan menjadi langkah lanjutan.
- Uji memakai server tiruan dan berkas uji EICAR, bukan malware nyata, termasuk batas terlampaui dan basis data usang.
- Batas memori 4 GiB (pemilik, 2026-12-22); sisa memori server diukur sebelum pemasangan.
- Berkas yang objeknya tidak ada di penyimpanan ditahan, tidak ditolak. Penolakan tidak dapat ditarik kembali, dan mengunggah isi yang sama sesudahnya ditolak sebagai duplikat, padahal penyebabnya bisa hanya penyimpanan yang salah pasang.

## Dua kontainer (2026-12-22)

Image resminya menjalankan daemon dan `freshclam` bersama. `ops/ssk/clamav.override.yaml` memisahkannya, dari image yang sama:

- **Daemon** mengurai berkas asing, jadi jaringannya tidak punya jalan keluar dan volume tanda tangannya hanya-baca. Batasnya 3 GiB.
- **`freshclam`** membutuhkan jalan keluar dan tidak pernah menerima berkas. Batasnya 1 GiB.

[Dokumentasi ClamAV](https://docs.clamav.net/manual/Installing/Docker.html) kurang menyarankan pemisahan ini, karena `freshclam` tidak dapat memberi tahu daemon bahwa ada basis data baru. Daemon memeriksanya sendiri tiap sepuluh menit, dan keterlambatan itu kecil dibanding batas umur yang dihitung dalam hari.

Daemon dijalankan langsung, bukan lewat skrip awal image. Skrip itu tetap hidup setelah daemonnya mati, sehingga Docker tidak pernah menyalakannya lagi. Dengan cara ini, daemon yang mati saat memeriksa satu berkas hidup lagi, dan pekerjaan meneruskan ke berkas berikutnya setelah menunggu paling lama dua menit.

## Diukur pada daemon nyata (2026-12-22)

Di mesin kerja, bukan di server: ClamAV 1.5.5 dengan tanda tangan 28210, `clamd.conf` dan pembatasan dari `ops/ssk/`.

- **Memori:** daemon memakai 961 MiB saat diam dan paling tinggi 2,0 GiB selama memuat tanda tangan baru di samping yang lama. Dokumentasinya menyebut 2,4 GiB. `freshclam` memakai paling tinggi 678 MiB saat menguji unduhannya.
- **Waktu:** daemon siap setelah 12 sampai 14 detik, atau 23 detik saat mesinnya sibuk. PDF bersih 10 MiB dijawab dalam 125 milidetik.
- **Ditolak:** berkas uji EICAR, juga di dalam aliran PDF yang terkompresi dan di belakang aliran lain.
- **Ditahan, tidak pernah dinyatakan bersih:** isi yang melampaui batas daemon, misalnya satu aliran 128 MiB, dua belas aliran 64 MiB, gzip berisi 500 MiB, atau 10.500 objek. Yang paling lama memakai 45 detik.
- **Dinilai bersih walaupun memuat EICAR:** aliran PDF yang rusak, yaitu yang terpotong atau tanpa kepala zlib. Daemon tidak membongkarnya. Ini sisa risiko THR-011.
- **Kiriman di atas `StreamMaxLength`** tidak dijawab: daemon memutus sambungan. Berkas itu ditahan (`connection_lost`) dan berkas lain tetap diperiksa.
- **Dinilai bersih dengan tanda tangan yang tidak lengkap:** daemon yang hanya memuat basis `daily` tetap menjawab bersih, dan versinya tidak menunjukkan bahwa `main` tidak ada. Volume baru terisi lengkap dari image, jadi ini hanya terjadi bila isinya hilang. Jumlah tanda tangan di lognya membedakannya: 3,6 juta bila lengkap, 0,34 juta tanpa `main`.
- **Dua kontainernya:** volume tanda tangan yang baru terisi dari image, walaupun daemon memasangnya hanya-baca. Daemon yang dimatikan paksa saat memeriksa satu berkas hidup lagi sendiri: berkas itu ditahan sebagai `scanner_restarted`, dan berkas berikutnya dinilai. `freshclam` mengambil tanda tangan dari cermin lokal dan mengujinya dalam 17 detik, lalu daemon memuatnya sendiri. Untuk uji itu jarak pemeriksaannya (`SelfCheck`) dipersingkat dari sepuluh menit menjadi lima detik.
- **Belum diuji:** unduhan tanda tangan dari internet. Ujinya memakai cermin lokal.

## Versi yang dipatok

ClamAV 1.5.5 dengan digest, karena image itulah yang diuji di atas. Seri 1.5 bukan seri dukungan panjang; seri 1.4 adalah seri dukungan panjang dengan unduhan tanda tangan sampai 2028-08-15 ([kebijakan ClamAV](https://docs.clamav.net/faq/faq-eol.html), dibaca 2026-12-22). Dengan 1.5 versinya harus dinaikkan lebih sering. Bila terlambat, unduhan tanda tangan dapat diblokir dan berkas ditahan sebagai `signatures_outdated`; tidak ada berkas yang lolos karenanya.
