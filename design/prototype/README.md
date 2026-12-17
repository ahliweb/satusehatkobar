# Prototipe Satu Sehat Kobar

Buka `index.html` di peramban. Tidak perlu jaringan atau server. Semua nama, nomor, dan angka adalah contoh, dan perubahan hilang saat halaman dimuat ulang.

- **Lihat sebagai** mengganti peran dalam empat kelompok: dinas, puskesmas, UPTD lain, dan mitra wilayah dari pusat sampai RT.
- **Keadaan** menampilkan daftar saat memuat atau gagal.
- **Ulangi dari awal** mengembalikan data contoh sebelum peserta berikutnya.

Setiap lembaga contoh memakai satu jalur naskah: kertas, TTE lewat SSK, atau SRIKANDI. Tanda tangan elektronik dan SRIKANDI adalah simulasi; tidak ada layanan yang dihubungi. Kode OTP simulasi tampil di layar.

## Konfirmasi kata sandi

Dua tindakan meminta konfirmasi tambahan: Ganti QR di titik buku tamu (alasan wajib) dan Tetapkan pejabat (Plh, Plt, atau Definitif; kata sandi sekali lagi, sesuai SOP-002 langkah 4). Kata sandi di prototipe hanya diminta terisi dan tidak diperiksa. Batal berarti tidak ada pejabat yang ditetapkan.

Satu Surat Tugas contoh, ST-5MWQD, menunggu verifikator keuangan dengan uang harian enam hari untuk tugas satu hari. Ia dipakai untuk tugas UXT-013 di [rencana uji](../../docs/ssk/ux.md).

## Buku tamu

Modul buku tamu memakai data contoh juga. Titik buku tamu bisa milik unit mana pun; ada tiga titik contoh: Lobi Dinas Kesehatan Contoh (QR hidup, kata sandi hidup), Ruang Bidang Contoh A (QR hidup, tanpa kata sandi), dan Pendaftaran tamu Puskesmas Contoh 1 (QR mati).

Kode QR di detail titik dan di poster adalah kode asli yang dapat dipindai. Isinya alamat isian titik, misalnya `https://ssk.dinkes.top/tamu/k7m3q9`. Tokennya contoh, sehingga memindainya belum membuka buku tamu: prototipe tidak terhubung ke server. Kode dibuat oleh pustaka `qrcode-generator` yang ikut dibundel ke `index.html`, sehingga prototipe tetap satu berkas tanpa jaringan.

| Alamat | Untuk | Isi |
| --- | --- | --- |
| `#/buku-tamu` | Petugas tamu, pejabat, admin, auditor | Tamu hari ini menurut cakupan titik; saring titik dan status, cari nama atau instansi, tombol Pulang |
| `#/buku-tamu-baru` | Petugas tamu (T1, T2) | Catat tamu di loket, dengan "Periksa N isian" |
| `#/buku-tamu/<id>` | Sama | Rincian, catat pulang, Koreksi dan Batalkan (alasan wajib), riwayat perubahan |
| `#/rekap-tamu`, `#/rekap-tamu/cetak` | Sama | Rekap per hari, titik, dan jenis keperluan; cetak buku A4 mendatar; Unduh CSV hanya simulasi |
| `#/titik-tamu`, `#/titik-tamu/<id>`, `#/titik-tamu/baru`, `#/titik-tamu/<id>/poster` | Admin (auditor hanya membaca) | Pengaturan titik, kata sandi aktif atau mati, Ganti QR, poster QR |
| `#/tamu/<token>` | Tamu, tanpa akun | Halaman isi mandiri: kata sandi bila hidup, formulir, tanda terima, "Saya sudah pulang" |

Token contoh: Lobi `k7m3q9` (kata sandi uji `contoh123`), Ruang Bidang `b4x8t2`, Puskesmas `p6z1w5`. Pilih "Petugas tamu dinas" atau "Petugas tamu puskesmas" di Lihat sebagai. Nomor HP disamarkan di daftar; lengkap hanya di rincian untuk petugas tamu dan auditor. Tanda tangan digambar di kanvas dan disimpan sebagai data URL, tetapi karena kebijakan keamanan halaman tidak mengizinkan gambar, tampilannya digambar ulang dari goresan. Batas 5 percobaan kata sandi adalah nilai simulasi.

Foto tamu wajib di kedua saluran (keputusan pemilik 17 Desember 2026). Prototipe tidak membuka kamera: di formulir petugas dan formulir QR, tombol Ambil foto memasang gambar contoh bertanda FOTO CONTOH, dan tombol Kamera tidak dapat dipakai (simulasi) menunjukkan jalur galat: tanpa foto, catatan tidak tersimpan dan nomor urut tidak terpakai. Foto dibuka dengan tombol Lihat foto oleh petugas tamu, auditor, dan pegawai yang dituju (Beranda pegawai atau rincian kunjungan); pejabat unit dan admin hanya melihat bahwa foto ada. Setiap pembukaan tercatat di daftar Pembukaan foto pada rincian, yang hanya terlihat oleh petugas dan auditor. Foto tidak muncul di daftar, rekap, dan cetakan. Kunjungan V6 menunjukkan keadaan foto yang sudah dihapus; jumlah hari masa simpan belum ditetapkan pemilik, jadi itu contoh tampilan saja.

## Persetujuan terlambat

Tidak ada jalur mendesak untuk Surat Tugas (keputusan pemilik OD-07, 17 Desember 2026). Langkah persetujuan yang terbuka lebih lama dari batas tunggunya ditandai **Terlambat** di antrean Persetujuan dan di Beranda; urutan tetap yang paling lama di atas. Batasnya `maxWaitWorkDays` langkah, atau 2 hari kerja bila kosong; layar Alur persetujuan menampilkannya per langkah, hanya baca. Waktu yang dihitung hanyalah waktu pada Senin sampai Jumat: terlambat bila waktu kerja yang lewat lebih dari batas x 24 jam, jadi langkah yang dibuka Kamis 09.00 terlambat mulai Senin 09.01. Hari libur nasional tidak dihitung karena kalendernya belum ada. Data contoh: ST-8HDPL (Pejabat Contoh 04, penyetuju akhir) menunggu sejak Rabu 27 Januari 2027 dan terlambat; Surat Tugas contoh lain belum terlambat.

Tugas untuk peserta ada di [rencana uji usabilitas](../../docs/ssk/ux.md).

## Bahan yang siap dibagikan

| Berkas | Isi |
| --- | --- |
| [`samples/duty-and-travel-letters.pdf`](samples/duty-and-travel-letters.pdf) | Contoh cetak: ST kertas, ST elektronik, SPD halaman depan dan belakang |
| [`screens/`](screens) | Gambar layar, terang dan gelap, desktop dan ponsel (awalan `m-`) |

Keduanya dibuat dari prototipe dengan `bun run ssk:prototype:export`. Jalankan lagi setiap kali prototipe berubah. Jangan menyunting hasilnya. Perintah ini memerlukan peramban dan `pdfunite` (paket `poppler-utils`).

## Mengubah prototipe

| Berkas | Isi |
| --- | --- |
| `design/prototype/src/rules.js` | Aturan bisnis menurut [algoritma.md](../../docs/ssk/algoritma.md) |
| `design/prototype/src/data.js` | Data contoh |
| `design/prototype/src/app.js` | Layar UI-01 sampai UI-19 dan buku tamu |
| `design/prototype/src/qr.js` | Kode QR buku tamu: matriks dan gambar SVG |
| `design/prototype/src/prototype.css` | Gaya di atas token admin `apps/cms` |

Jalankan `bun run ssk:prototype`, lalu `bun run ssk:prototype:check`. Pemeriksaan kedua memerlukan peramban; setel `CHROME_PATH` bila Playwright tidak memilikinya.

Ini bukan kode produk. Kode produk tidak boleh mengimpornya.
