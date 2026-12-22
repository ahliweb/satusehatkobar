# ADR-SSK-0015: Pindaian bertanda tangan di penyimpanan objek privat

- Status: Diterima (pemilik, 2026-12-22: pilihan A)
- Tanggal: 2026-12-22
- Melaksanakan: OD-25 (pemilik, 2026-12-21)

## Konteks

OD-25 memutuskan bahwa isi pindaian disimpan di penyimpanan objek privat, bukan di direktori server aplikasi. Isinya memuat nama, NIP, dan tanda tangan (THR-012). Port `SskFileStore` (`put`, `get`, `remove`) sudah ada dengan satu adaptor sistem berkas. Aplikasi menolak unggahan dengan `503 STORAGE_UNAVAILABLE` bila tidak ada penyimpanan.

## Pilihan

- **A. Adaptor S3 di balik `SskFileStore`, isi dialirkan lewat aplikasi.** Bucket khusus SSK, tanpa akses publik.
- **B. Sama dengan A, tetapi unduhan memakai URL bertanda tangan sementara.**
- **C. Memakai bucket media platform** bersama berkas lain.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Izin diperiksa tiap unduhan; aplikasi menanggung lalu lintas | Hemat lalu lintas; tautan bisa diteruskan | Tanpa bucket baru; hak akses bercampur |
| Keamanan | Objek tidak pernah terjangkau dari luar | Siapa pun pemegang tautan dapat mengunduh | Salah setelan publik membuka semuanya |
| Performa | Satu lompatan tambahan | Terbaik | Sama dengan A |
| Kemudahan perawatan | Port sudah ada | Alur unduhan berubah | Siklus hidup bercampur |
| Skalabilitas | Cukup untuk volume surat | Baik | Baik |
| Aksesibilitas | Tidak relevan | Tidak relevan | Tidak relevan |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| UI/UX | Tidak berubah | Tidak berubah | Tidak berubah |
| Kompatibilitas | S3 API | S3 API | S3 API |
| Kompleksitas operasional | Satu bucket, satu pasang kunci | Sama | Paling rendah |
| Jangka panjang | Penyedia dapat diganti | Sama | Sulit dipisah kemudian |

## Keputusan

Pilihan A.

- Adaptor baru memenuhi port yang sama dan bekerja dengan layanan yang kompatibel S3. Pemanggil port harus diubah, karena unggah dan unduh sekarang memanggil penyimpanan di dalam transaksi basis data (`signed-file.ts`).
- `put` tidak boleh menimpa. Implementasi wajib memakai penulisan bersyarat atau membuktikan cara setara pada penyedia yang dipilih; bila penyedia tidak mendukung, penyedia itu tidak dipakai.
- Tidak ada objek publik. URL bertanda tangan tidak pernah keluar dari proses; bila dipakai untuk penulisan bersyarat, ia dibuat dan dipakai di dalam server.
- Kredensial hanya lewat variabel lingkungan bernama `SSK_FILE_STORE_*`, tidak pernah masuk repo atau log.
- Konfigurasi yang tidak lengkap sama dengan tidak ada penyimpanan (gagal tertutup). Tidak ada jalur mundur ke sistem berkas di produksi.
- Aplikasi web, pemindai, dan ekspor memakai adaptor yang sama, dengan dua pasang kunci: aplikasi web boleh tulis, baca, dan hapus; pemindai dan ekspor hanya baca.
- Bila `SSK_FILE_STORE_DIR` dan variabel S3 sama-sama terisi, konfigurasi ditolak sebagai tidak sah. Nama kredensial tidak memakai awalan yang dapat tertukar dengan variabel direktori.

## Syarat rancangan sebelum kode

1. **Alur di luar transaksi.** Unggah: transaksi pertama memeriksa izin, idempotensi, dan mengunci kunci; `put` di luar transaksi; transaksi kedua memeriksa ulang status lalu menyisipkan baris. Unduh: baca baris di bawah RLS, commit, baru `get`. Ada batas waktu, `remove` upaya terbaik bila hasil `put` tidak pasti, dan cara menemukan objek yatim.
2. **`null` hanya untuk kunci yang pasti tidak ada.** Bucket hilang, ditolak (403), dan jawaban lain menjadi `unavailable`. Pemindai memeriksa bucket di awal. Alasannya: `null` membuat berkas `rejected` secara permanen (`file-scan.ts`, `sql/9025`).
3. **Peralihan.** Pemindai dihentikan selama berkas disalin dan sidiknya diverifikasi.
4. **Penulisan bersyarat dibuktikan.** Klien S3 bawaan Bun tidak mendukung `If-None-Match` (diperiksa 2026-12-22, lihat Pelaksanaan). Syarat menerima penyedia: dua `put` serentak atas kunci yang sama menghasilkan tepat satu keberhasilan. HEAD lalu PUT tidak setara.
5. **`get` membatasi ukuran saat membaca aliran**, bukan sesudahnya.

## Diputuskan 2026-12-22

Penyedia: Cloudflare R2 (pemilik). Penyedia baru dipakai setelah syarat nomor 4 lulus pada R2.

## Pelaksanaan (2026-12-22)

Kodenya ada dan diuji terhadap server tiruan yang berbicara S3. Belum ada bucket, jadi belum ada yang dibuktikan pada R2.

- **Penulisan bersyarat (syarat 4).** `Bun.S3Client` 1.4.5 tidak punya pilihan untuk `If-None-Match`. Karena itu adaptor membuat alamat bertanda tangan di dalam proses, berlaku 60 detik, dan mengirimnya sendiri dengan `If-None-Match: *`. Alamat itu tidak pernah masuk jawaban, log, atau galat.
- **Pemeriksaan pada bucket nyata.** `bun run ssk:file-store:check` menjalankan syarat 4 lima kali dan memeriksa bahwa kunci yang tidak ada dijawab sebagai tidak ada. Dengan `--read-only` ia memeriksa bahwa penulisan dengan pasangan kunci pekerjaan latar ditolak. R2 baru dipakai setelah keduanya menjawab `OK`. Bagaimana R2 menjawab saat ia sendiri gagal tidak ikut diperiksa.
- **Objek yang tidak ada (syarat 2)** kini menahan berkasnya dan tidak lagi menolaknya ([ADR-SSK-0008](0008-pemindaian-pindaian.md)). Bucket yang kosong, keliru, atau baru sebagian tersalin karena itu tidak membuat satu berkas pun ditolak, dan pemindai tidak perlu memeriksa bucketnya di awal.
- **Dua pasang kunci.** Izin token R2 yang dipakai: "Object Read & Write" untuk `cms`, "Object Read only" untuk layanan `jobs` dan `jobs-dedicated`, masing-masing dibatasi ke satu bucket. Keduanya juga dapat mendaftar isi bucket.
- **Berkas yatim (syarat 1)** dapat tertinggal bila proses mati, bila hasil `COMMIT` tidak diketahui, atau bila penyimpanan gagal saat mengunggah dan sekali lagi saat menghapus. Baris tanpa objek lebih buruk daripada objek tanpa baris, jadi pada keadaan kedua objeknya dibiarkan. Cara menemukannya ada di [penerapan.md](../penerapan.md) bagian 12.

## Belum diputuskan

Wilayah penyimpanan, enkripsi di sisi penyedia, masa simpan, dan cara mencadangkan: `(ditetapkan pemilik; belum ditetapkan)`.

## Akibat

- Pemasangan bucket, kunci dengan hak minimum, dan pencadangannya adalah langkah pemilik ([penerapan.md](../penerapan.md) bagian 12).
- Bila sudah ada pindaian di direktori saat peralihan, perlu langkah salin dan verifikasi sidik sebelum adaptor diganti.
- Uji: gagal tertutup, penolakan penimpaan, batas ukuran `get`, dan `remove` atas objek yang tidak ada.
