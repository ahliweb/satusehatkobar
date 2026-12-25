# Hasil uji beban dan pemakaian di ponsel

## Metadata

- Version: `v0.3.1`
- Last updated: `2026-12-25`
- Changeset: `Ekspor keluar pada lima tahun data, sebelum dan sesudah #314 (REQ-036). Sebelumnya: Lima tahun data sebelum dan sesudah #308, dan sepuluh bacaan tambahan bagi pejabat (NFR-01). Sebelumnya: Hasil pada satu tahun data, sebelum dan sesudah #307, dan pada lima tahun data; pilihan baru pada alatnya (NFR-01). Sebelumnya: Dokumen awal (S1/23): alat uji beban ssk:load, spesifikasi e2e admin-ssk-mobile.e2e.ts, angka terukur secara lokal, temuan topbar 20 piksel terlalu lebar pada layar 360 piksel, dan langkah pemilik untuk staging dan ponsel nyata.`

Dokumen ini mencatat **pengukuran**, bukan klaim. Semua angka berasal dari satu mesin, dengan aplikasi, PostgreSQL, dan pembangkit beban di mesin yang sama. Angka ini **bukan kapasitas staging atau produksi**. NFR-01 menyebut "uji beban di staging" sebagai cara mengukur ([blueprint.md](blueprint.md) bagian 6); pengukuran di staging adalah langkah operator di bagian "Langkah pemilik dan operator" di bawah, dan belum dilakukan.

**Ringkasnya:** p95 setiap bacaan layar SSK yang diukur di bawah 500 ms sesudah perbaikan #307 dan #308, pada satu tahun data (4.300 ST) dan pada lima tahun data (20.000 ST). Sebelum #307, 8 dari 38 bacaan melewatinya pada satu tahun data. Dengan #307 saja, 9 dan 8 dari 48 bacaan melewatinya pada lima tahun data.

## Apa yang diukur dan terhadap apa

- **NFR-01** (OD-12, ditetapkan pemilik 17 Desember 2026): p95 waktu jawab API baca 500 ms pada 200 pengguna aktif. Hanya angka ini yang menjadi sasaran. Laporan tidak menyatakan lulus atau gagal pada tahap yang bukan beban yang disepakati.
- **REQ-037** (TST-037-1, TST-037-2): dapat dipakai di ponsel pada lebar 360 piksel tanpa gulir mendatar, dan dapat diputuskan hanya dengan papan ketik. Ukurannya menurut spesifikasi adalah "keberhasilan tugas pada uji usabilitas di ponsel"; uji usabilitas itu pekerjaan pemilik (K/02) dan belum dilakukan.
- **Waktu muat di ponsel:** tidak ada angka sasaran yang diputuskan. Nilainya `(ditetapkan pemilik; belum ditetapkan)`; yang tercatat hanya angka terukur.

## Cara mengulang

Semuanya hanya terhadap build lokal dan basis data sekali pakai milik sendiri. Alat uji menolak alamat yang bukan loopback dan basis data yang bukan lokal, tanpa tombol untuk melonggarkannya.

```bash
# 1. PostgreSQL sekali pakai (contoh), lalu migrasi dan build di apps/cms
#    Dengan "-c jit=off" sesudah nama image, JIT mati untuk seluruh server.
docker run -d --name ssk-uji --cpus=2 -e POSTGRES_USER=awcms -e POSTGRES_PASSWORD=<sandi-lokal> \
  -e POSTGRES_DB=awcms -p 127.0.0.1:<port>:5432 postgres:18.7
export DATABASE_URL=postgres://awcms:<sandi-lokal>@127.0.0.1:<port>/awcms
cd apps/cms && bun run db:migrate && bun run build

# 2. Jalankan aplikasi hasil build di loopback, dengan peran basis data produksi.
#    Lebih dulu, sebagai pemilik basis data: ALTER ROLE awcms_app LOGIN PASSWORD '<sandi-lokal>';
#    (begitu pula awcms_worker dan awcms_setup, untuk WORKER_DATABASE_URL dan SETUP_DATABASE_URL)
DATABASE_URL=postgres://awcms_app:<sandi-lokal>@127.0.0.1:<port>/awcms \
  APP_URL=http://127.0.0.1:4390 HOST=127.0.0.1 PORT=4390 bun ./dist/standalone-entry.mjs

# 3. Uji beban pada satu tahun data (membuat tenant sekali pakai lewat setup/initialize, atau --tenant-id)
bun run ssk:load -- --base-url http://127.0.0.1:4390 --history 4000 --json hasil.json
#    Lima tahun data, tanpa tahap 150 per detik
bun run ssk:load -- --base-url http://127.0.0.1:4390 --history 19700 \
  --stage peak:1.5:60 --stage burst:15:30 --json hasil-lima-tahun.json

# 4. Uji ponsel (butuh E2E_TENANT_ID dari tenant yang sama)
E2E_BASE_URL=http://127.0.0.1:4390 E2E_TENANT_ID=<id> \
  bun --bun playwright test --project=write --no-deps tests/e2e/admin-ssk-mobile.e2e.ts
```

`bun run ssk:load` menyemai 20 lembaga (UPTD laboratorium sintetis), masing-masing dengan satu kepala, satu penyetuju akhir, satu operator surat, dan tujuh pegawai: tepat 200 pengguna aktif. Ia lalu menulis 15 ST per lembaga lewat API sebenarnya (buat, isi, ajukan, putuskan, terbitkan), supaya bacaan bertemu baris dalam setiap keadaan: menunggu kepala, menunggu penyetuju akhir, disetujui, terbit. Semua nama sintetis ("Pegawai Contoh ...").

Dua pilihan menambah isi dan ketelitiannya (#307):

- `--history <n>` menambah `n` ST selesai dari setahun terakhir, separuhnya di lembaga pertama. Setiap ST itu salinan ST yang terbit lewat API beserta putaran, langkah, keputusan, surat, dan nomornya, dengan empat pelaksana dan satu pindaian bersih; separuhnya berbiaya dan tiga dari lima berasal dari agenda. Sesudahnya hanya tabel yang bertambah yang dianalisis, seperti yang dilakukan autovacuum. Tanpa pilihan ini tidak ada riwayat.
- `--each <n>` (bawaan 20) mengukur setiap bacaan di lembaga pertama satu per satu, sebelum tahap bebannya, untuk enam pembaca: pegawai, kepala, penyetuju akhir, operator surat, admin lembaga, dan auditor. Sejak #308 ada 48 bacaan; sepuluh yang baru adalah pencarian ST, surat, dan buku nomor bagi kepala dan penyetuju akhir.

Aplikasinya harus tersambung sebagai `awcms_app`. Dengan sambungan superuser, aturan akses per baris tidak berlaku, jadi waktunya tidak ikut terukur.

Beban dibangkitkan **terbuka** (arrival tetap per detik, tidak menunggu jawaban) dengan tiga tahap yang berasal dari [system-design.md](system-design.md) bagian 6: jam tersibuk (1,5 per detik), lonjakan sepuluh kali (15 per detik), dan sepuluh kali lonjakan (150 per detik, batas yang diperkirakan di sana). Tiap kedatangan memilih satu dari 200 pengguna dan satu bacaan yang boleh dilakukan perannya. **Bobot campuran bacaan adalah penilaian, bukan hasil ukur**: pegawai membaca daftar dan detail STnya sendiri, pejabat membaca antrean dan detail, operator surat membaca buku nomor dan dokumen. Hanya bacaan yang sah menurut cakupan yang dipilih, supaya 404 dari cakupan tidak ikut terhitung sebagai waktu jawab layar.

## Hasil pada satu dan lima tahun data

Diukur 25 Desember 2026, antara 01.30 dan 05.46 WIB, dengan tiga build: sebelum kedua perbaikan (commit `e234bb950`), sesudah #307, dan sesudah #308, yang memuat keduanya. Build pertama dan kedua dibandingkan pada satu tahun data, build kedua dan ketiga pada lima tahun data, masing-masing dua kali. Untuk memisahkan kedua sebab #307, build pertama juga diukur satu kali pada server yang JIT-nya dimatikan. Pemanasan 10 detik tidak dihitung. Jalan percobaan dengan alat atau kueri yang belum final tidak dimuat.

- **Mesin:** 4 CPU logis (Intel Xeon E-2324G), RAM 15 GiB, Bun 1.4.5, dipakai bersama pekerjaan lain dengan beban rata-rata 18 sampai 44. Aplikasi dan pembangkit beban di mesin yang sama.
- **Basis data:** PostgreSQL 18.7 dalam kontainer yang dibatasi 2 CPU, dengan setelan bawaan. Aplikasi tersambung sebagai `awcms_app`.
- **Isi, satu tahun:** 4.300 ST, 8.600 langkah persetujuan, 8.300 keputusan, dan 4.040 surat, mengikuti perkiraan 4.000 ST per tahun di [system-design.md](system-design.md) bagian 6.
- **Isi, lima tahun:** 20.000 ST, 40.000 langkah, 39.700 keputusan, dan 19.740 surat.
- **Riwayat:** separuhnya milik satu lembaga. Ia tidak menambah peristiwa audit, yang tidak dibaca layar SSK mana pun.
- **Pegawai:** 308 orang di 25 unit, pada kedua isi.

### Beban campuran

Dua angka berarti dua jalan. Waktu dalam milidetik.

| Data       | Build             | Tahap                   | Berhasil             | p50           | p95             | Maks              |
| ---------- | ----------------- | ----------------------- | -------------------- | ------------- | --------------- | ----------------- |
| satu tahun | sebelum           | jam tersibuk, 1,5/detik | 90 dari 90           | 50,1 dan 60,8 | 138 dan 3.219   | 2.520 dan 6.967   |
| satu tahun | sebelum           | lonjakan, 15/detik      | 429 dan 239 dari 450 | 258 dan 2.007 | 2.261 dan 2.620 | 11.358 dan 16.311 |
| satu tahun | sebelum, JIT mati | jam tersibuk, 1,5/detik | 90 dari 90           | 52,3          | 177             | 3.207             |
| satu tahun | sebelum, JIT mati | lonjakan, 15/detik      | 383 dari 450         | 894           | 2.358           | 15.026            |
| satu tahun | sesudah #307      | jam tersibuk, 1,5/detik | 90 dari 90           | 33,6 dan 68,8 | 83,3 dan 183    | 159 dan 270       |
| satu tahun | sesudah #307      | lonjakan, 15/detik      | 450 dari 450         | 43,4 dan 65,4 | 112 dan 211     | 252 dan 370       |
| lima tahun | sesudah #307      | jam tersibuk, 1,5/detik | 90 dari 90           | 81,7 dan 106  | 323 dan 472     | 758 dan 632       |
| lima tahun | sesudah #307      | lonjakan, 15/detik      | 450 dari 450         | 105 dan 1.666 | 460 dan 2.657   | 1.178 dan 5.476   |
| lima tahun | sesudah #308      | jam tersibuk, 1,5/detik | 90 dari 90           | 95,0 dan 91,6 | 184 dan 176     | 214 dan 245       |
| lima tahun | sesudah #308      | lonjakan, 15/detik      | 450 dari 450         | 158 dan 99,8  | 303 dan 255     | 450 dan 310       |

Yang gagal pada satu tahun data dijawab 503, karena antrean kerja interaktif sudah penuh. Satu pengecualian pada jalan kedua: pencarian pegawai yang dihentikan batas waktu kueri 15 detik, dan dijawab 404. Kedua jalan kode lama berbeda jauh pada jam tersibuk, karena tahap itu hanya berisi 90 permintaan: pencarian pegawai yang lambat tiga kali muncul pada jalan pertama dan tujuh kali pada jalan kedua.

Pada tahap 150 per detik dengan satu tahun data, 397 dan 223 dari 4.500 permintaan terlayani sebelum perbaikan, dan 1.453 dan 955 sesudah #307, atau sekitar 47 dan 31 per detik. Karena ada galat, p95 tahap itu tidak dibandingkan dengan sasaran.

### Setiap bacaan, satu per satu

Dua puluh kali per bacaan, tanpa beban lain dari alat uji, di lembaga yang memiliki separuh riwayatnya. Angkanya p95 dalam milidetik, dan dua angka berarti dua jalan. Yang dimuat hanya bacaan yang melewati 500 ms pada salah satu keadaan.

**Satu tahun data**, 38 bacaan. Yang tertinggi dari 30 bacaan lainnya 312 ms.

| Pembaca         | Bacaan                      | Sebelum         | Sebelum, JIT mati | Sesudah #307 |
| --------------- | --------------------------- | --------------- | ----------------- | ------------ |
| pegawai         | cari pegawai                | 2.203 dan 3.034 | 3.392             | 44 dan 123   |
| kepala          | antrean persetujuan         | 2.393 dan 3.310 | 260               | 179 dan 296  |
| kepala          | detail ST                   | 572 dan 1.158   | 153               | 123 dan 227  |
| kepala          | jejak ST                    | 628 dan 1.087   | 288               | 182 dan 346  |
| penyetuju akhir | detail ST                   | 577 dan 1.058   | 227               | 159 dan 311  |
| penyetuju akhir | jejak ST                    | 761 dan 1.073   | 344               | 192 dan 391  |
| admin lembaga   | cari di daftar jabatan      | 2.483 dan 3.246 | 3.184             | 73 dan 143   |
| admin lembaga   | jabatan yang belum tercatat | 2.554 dan 3.365 | 3.112             | 123 dan 221  |

Delapan bacaan melewati 500 ms sebelum perbaikan, tiga bila hanya JIT yang mati, dan tidak satu pun sesudah #307. Build sesudah #308 diukur satu kali dengan 48 bacaan: yang tertinggi 245 ms (jabatan yang belum tercatat admin lembaga), dan lonjakan 15 permintaan per detik dijawab dengan p95 180 ms.

**Lima tahun data**, 48 bacaan. Yang tertinggi dari 37 bacaan lainnya 445 ms.

| Pembaca         | Bacaan              | Sesudah #307    | Sesudah #308 |
| --------------- | ------------------- | --------------- | ------------ |
| pegawai         | cari ST             | 344 dan 530     | 184 dan 287  |
| pegawai         | jejak ST            | 328 dan 618     | 300 dan 122  |
| kepala          | antrean persetujuan | 1.354 dan 1.288 | 246 dan 263  |
| kepala          | detail ST           | 530 dan 750     | 178 dan 93   |
| kepala          | jejak ST            | 1.192 dan 1.555 | 158 dan 305  |
| kepala          | cari ST             | 611 dan 660     | 213 dan 301  |
| penyetuju akhir | antrean persetujuan | 896 dan 681     | 149 dan 188  |
| penyetuju akhir | daftar ST           | 680 dan 491     | 264 dan 234  |
| penyetuju akhir | detail ST           | 531 dan 481     | 157 dan 291  |
| penyetuju akhir | jejak ST            | 717 dan 1.088   | 183 dan 208  |
| penyetuju akhir | cari ST             | 516 dan 492     | 240 dan 306  |

Dengan #307 saja, 9 dan 8 bacaan melewati 500 ms. Sesudah #308 tidak satu pun; yang tertinggi 436 ms, yaitu buku nomor kepala. Pada tahap lonjakan, p95 antrean persetujuan turun dari 1.031 dan 4.407 ms menjadi 330 dan 304 ms. Pegawai di tabel ini orang yang ekstrem: alat uji menjadikannya pelaksana pada sekitar 2.600 ST dan pembuat sekitar 1.400 ST.

### Penyebab dan perbaikannya

- **Kompilasi JIT (#307).** PostgreSQL mengompilasi kueri yang perkiraan biayanya melewati sebuah batas. Aturan akses setiap tabel SSK membaca tabel SSK lain yang juga beraturan, dan semuanya masuk ke perkiraan itu. Antrean persetujuan seorang kepala, detail ST, dan jejak ST melewatinya. Dicatat terpisah dengan `auto_explain` pada 4.200 ST: kueri yang mencari langkah seorang kepala dikompilasi selama 2,2 sampai 3,1 detik, dan tanpa JIT selesai dalam 41 milidetik. Transaksi SSK sekarang mematikan JIT untuk dirinya sendiri; setelan server tidak disentuh.
- **Pencarian pegawai (#307).** JIT bukan sebabnya: tanpa JIT pun p95 ketiganya tetap di atas tiga detik. Aturan akses tabel jabatan mencari ST yang diikuti setiap orang, sehingga perkiraan biayanya naik bersama jumlah ST, sampai rencana yang baik tampak sama mahalnya dengan yang buruk. PostgreSQL lalu memasangkan setiap pegawai dengan setiap kantor, dan membaca semua pegawai sekali lagi untuk setiap pasangan. Dengan 426 pegawai, kueri lama pemilih pelaksana membaca 16 juta baris begitu ada 400 ST, dan kurang dari 4.000 tanpa ST itu. Kuerinya sekarang menentukan dulu siapa yang ada di halaman hasilnya; nama unit dan jabatan baru digabungkan sesudah itu.
- **ID yang dibawa setiap permintaan (#308).** Aturan akses mencocokkan setiap baris dengan daftar ID ST yang dibawa permintaan. Bagi kepala dan penyetuju akhir itu semua ST yang pernah mereka tangani, hampir 10.000 pada lima tahun data. PostgreSQL menelusuri daftar itu untuk setiap aturan di sebuah kueri, juga ketika baru menyusun rencananya: merencanakan satu daftar ST memakan 161 ms, menjalankannya 63 ms. Permintaan tentang satu ST, satu langkah, atau antrean sekarang hanya membawa ID yang dituju. Daftar ST menentukan dulu ST di halamannya, lalu membaca isinya dengan ID halaman itu saja.
- **Pencarian ST seorang pejabat (#308).** Daftar ID tadi disusun dengan menanyakan, untuk setiap langkah, apakah pejabat itu pernah memutuskannya. Setiap pertanyaan melewati aturan akses tabel keputusan, dan semuanya memakan 108 sampai 167 ms per permintaan. Sekarang ST-nya dicari lewat jabatan yang ia pegang dan lewat keputusannya pada jabatan yang sudah ia tinggalkan, dalam 42 sampai 85 ms.

Keputusan bukan bacaan, jadi tidak ada di tabel di atas. Diukur pada satu sambungan tanpa HTTP, tujuh kali: median satu keputusan penyetuju akhir turun dari 1.010 menjadi 109 ms, dan keputusan kepala dari 393 menjadi 33 ms.

Siapa yang melihat apa tidak berubah. Uji integrasi `ssk-read-volume-db` memeriksa setelan JIT, menghitung baris yang dibaca, dan mencatat ID yang dibawa, bukan waktunya, sehingga hasilnya tidak bergantung pada kesibukan mesin. `ssk-request-focus-db` membandingkan jawaban permintaan yang dipersempit dengan yang membawa semua ID, untuk keenam peran S1 dan kesembilan keadaan ST.

## Ekspor keluar pada lima tahun data

Diukur 25 Desember 2026, antara 07.06 dan 11.55 WIB, di mesin yang sama dan pada isi lima tahun yang sama: 444.253 baris di 22 tabel, dengan 91.579 cuplikan. Penyimpanan pindaiannya kosong, jadi foldernya tidak memuat PDF: 91.603 berkas, 209 MB. "Sebelum" berarti kode sampai #312, "sesudah" berarti #314.

| Yang diukur                                     | Sebelum                                | Sesudah                      |
| ----------------------------------------------- | -------------------------------------- | ---------------------------- |
| Puncak memori ekspor                            | 1,8 sampai 2,8 GiB                     | 387 sampai 474 MiB           |
| Puncak memori pemeriksaan (`ssk:export:verify`) | 1,4 sampai 2,0 GiB                     | 349 sampai 403 MiB           |
| Di wadah yang dibatasi 2 GiB                    | selesai                                | selesai                      |
| Di wadah yang dibatasi 1 GiB                    | mati karena kehabisan memori, dua kali | selesai                      |
| Di wadah yang dibatasi 512 MiB, lalu 384 MiB    | tidak dicoba                           | selesai                      |
| Di wadah yang dibatasi 256 MiB                  | tidak dicoba                           | mati karena kehabisan memori |
| Pemeriksaan bila foldernya belum ada di cache   | 2.134 detik                            | 115 detik                    |

Puncak memori adalah memori residen terbesar prosesnya di host, tanpa batas. Batas wadah dihitung dengan cara lain, jadi kedua angka itu tidak sebanding langsung. Wadahnya tidak diberi swap.

Waktunya bergantung pada kesibukan mesin. Dijalankan bergantian pada beban rata-rata sekitar 27, ekspor kode lama memakan 35 detik dan pemeriksaannya 14 detik, dengan kode baru 21 dan 7 detik. Pada jalan sebelum itu mesinnya jauh lebih sibuk, dengan beban rata-rata sampai 65 dan swap yang hampir penuh: kode lama memakan 20 menit 27 detik dan pemeriksaannya 26 menit 21 detik. Kode baru yang menyusul, ketika bebannya sudah turun ke 28, memakan 27 dan 7 detik.

- **Memori.** Kode lama mengumpulkan semua baris ke-22 tabel sebelum menulis berkas pertamanya. Sekarang barisnya dibaca lewat cursor, 500 sekali baca, dari satu saat yang sama di basis data. Yang tetap di memori adalah satu baris per berkas untuk manifest, dan pada pemeriksaan isi tabel yang sedang diperiksa.
- **Pemeriksaan.** Urutan nama di sebuah direktori tidak mengikuti letak berkasnya di disk, jadi puluhan ribu berkas kecil dibaca melompat-lompat, dan sebagian besar dua kali. Sekarang urutannya mengikuti nomor inode. Yang dibaca dua kali hanya tabel, surat, dan putaran beserta bagiannya, karena isinya harus dicocokkan. Surat dan putaran itu dibaca sekelompok demi sekelompok.
- **Isinya sama.** Folder buatan kode lama dan kode baru dari basis data yang sama berisi berkas yang sama bita demi bita. Hanya manifestnya yang berbeda, pada ID dan waktu ekspor.

Yang belum diukur: ekspor dengan pindaian bertanda tangan. Pindaian dibaca satu per satu, paling besar 10 MiB, jadi yang bertambah waktunya, bukan memorinya.

## Hasil tanpa riwayat

Diukur 18 Desember 2026, 04.46 UTC. Aplikasinya waktu itu tersambung sebagai superuser, jadi waktu yang dipakai aturan akses per baris tidak ikut terukur, dan mencari pegawai belum termasuk bacaannya. Build dari commit `180ed6b3b` ditambah perubahan irisan ini (satu perubahan CSS topbar, lihat temuan di bawah). Bun 1.4.5. Mesin: 4 CPU logis (Intel Xeon E-2324G), RAM 15 GiB, dipakai bersama pekerjaan lain; PostgreSQL 18.7 dalam kontainer dibatasi 1 CPU; aplikasi dan pembangkit beban di mesin yang sama.

Isi basis data saat tahap dimulai (seluruh tenant, termasuk beberapa jalan percobaan sebelumnya): 337 ST, 674 langkah persetujuan, 331 keputusan, 44 dokumen, 1.395 peristiwa audit. Itu **sekitar 1% dari volume satu tahun** menurut [system-design.md](system-design.md) bagian 6 (4.000 ST dan 224.000 baris per tahun). Pengaruh volume yang lebih besar diukur kemudian; hasilnya di bagian di atas.

Pemanasan 10 detik, tidak dihitung. Satu jalan penuh; tidak diulang, sehingga sebaran antar jalan belum diketahui.

| Tahap                 | Laju      | Lama     | Terjadwal | Berhasil | Gagal | p50     | p95      | p99      | Maks     |
| --------------------- | --------- | -------- | --------- | -------- | ----- | ------- | -------- | -------- | -------- |
| jam tersibuk          | 1,5/detik | 60 detik | 90        | 90       | 0     | 7,5 ms  | 29,2 ms  | 162,9 ms | 162,9 ms |
| lonjakan              | 15/detik  | 30 detik | 450       | 450      | 0     | 18,5 ms | 102,7 ms | 183,8 ms | 251,1 ms |
| sepuluh kali lonjakan | 150/detik | 30 detik | 4.500     | 4.475    | 25    | 12,4 ms | 182,8 ms | 294,2 ms | 400,4 ms |

- **NFR-01, tahap jam tersibuk dan lonjakan:** p95 terukur 29,2 ms dan 102,7 ms, di bawah sasaran 500 ms **pada pengukuran lokal ini**, dengan nol galat. Itu belum menjawab NFR-01 di staging.
- **Tahap sepuluh kali lonjakan:** 25 dari 4.500 permintaan dijawab 503. Log aplikasi mencatat `database.pool.rejected` untuk kelas kerja `interactive`: delapan permintaan aktif dan antrean penuh 32. Itu perilaku pelindung platform (batas koneksi dan antrean), sesuai perkiraan [system-design.md](system-design.md) bahwa antrean kerja interaktif habis di sekitar 160 permintaan per detik. Karena ada galat, p95 182,8 ms **tidak dibandingkan** dengan sasaran; laju galat yang dapat diterima `(ditetapkan pemilik; belum ditetapkan)`.
- **Bacaan per operasi** (p95, tahap lonjakan 15/detik): daftar ST 111,7 ms, detail ST 82,8 ms, antrean persetujuan 79,8 ms, jejak ST 124,5 ms, daftar agenda 118,5 ms, buku nomor 107,6 ms, dokumen 178,6 ms. Tabel lengkap per operasi dan tiap tahap dicetak oleh `bun run ssk:load`.
- **Tulis saat penyemaian** (20 lembaga paralel, bukan beban terukur): median 80 sampai 196 ms; p95 124 sampai 498 ms (dicatat per operasi oleh alat uji). NFR-01 hanya menyebut API baca, jadi ini keterangan, bukan hasil.

## Yang belum diukur

- Staging, dan jaringan nyata antara pengguna dan server (Cloudflare, Traefik).
- Lebih dari lima tahun data. Daftar ST seorang pejabat tetap membawa ID semua ST yang pernah ia tangani, paling banyak 20.000.
- Beban saat pemindai berkas, pekerja, dan cadangan berjalan.
- Jumlah pegawai yang nyata, yang belum diketahui, dan pencarian pegawai oleh auditor, yang membaca semua lembaga. Kuerinya saja sudah dicoba dengan 2.000 pegawai di 120 unit: 7.000 sampai 14.000 baris terbaca, dan jalan pertamanya 46 sampai 210 ms.
- Bacaan yang isinya tidak bertambah bersama ST, yaitu alur persetujuan, templat naskah, daftar kode rekening, dan logo, serta pratinjau langkah persetujuan dan unduhan pindaian.
- Penulisan di bawah beban (menyetujui, menerbitkan) dan nomor surat di bawah persaingan; yang terakhir dibuktikan oleh uji integrasi, bukan oleh angka waktu.
- Memori dan CPU aplikasi per tahap: tidak direkam oleh alat ini.
- Pengguna "aktif" di sini dimodelkan lewat laju kedatangan sistem-design (1,5 per detik pada jam tersibuk), bukan 200 orang yang menekan tombol bersamaan. Model lain (misalnya waktu berpikir lima detik per pengguna, sekitar 40 per detik) belum dijalankan; tahap lonjakan 15 per detik dan sepuluh kali lonjakan melingkupi rentang itu sebagian.

## Hasil pemakaian di ponsel (Chromium, emulasi 360 x 800, sentuh, skala 3)

Spesifikasi: `apps/cms/tests/e2e/admin-ssk-mobile.e2e.ts`, terhadap server dan PostgreSQL nyata, empat uji, semuanya lulus pada build ini.

| ID         | Yang diperiksa                                                                                                                                                                                                                                                                                                                                               | Hasil                                                                                                                                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TST-037-1  | Kepala membuka tinjauan UI-07 pada 360 piksel: halaman tidak bergulir mendatar, tidak ada elemen yang menjorok keluar kecuali di dalam kotak gulirnya sendiri, dan ringkasan, pilihan setujui dan kembalikan, kolom alasan, serta tombol kirim terjangkau hanya dengan menggulir ke bawah dan berada di dalam layar; tombol kirim sekurangnya 24 x 24 piksel | Lulus (setelah perbaikan topbar di bawah)                                                                                                                                                                                                                                              |
| TST-037-2  | Hanya papan ketik: dari dalam tinjauan, Tab mencapai pilihan setujui, lalu tombol kirim, setiap perhentian menunjukkan penanda fokus yang terlihat, Spasi memilih dan Enter mengirim, dan basis data memuat satu keputusan `approve` oleh kepala                                                                                                             | Lulus                                                                                                                                                                                                                                                                                  |
| UI-01      | Beranda kepala pada 360 piksel: tidak bergulir mendatar, tautan tugas terjangkau, dicapai dengan Tab dengan penanda fokus, dan Enter membuka tinjauan                                                                                                                                                                                                        | Lulus                                                                                                                                                                                                                                                                                  |
| Pengukuran | Waktu dari permintaan tinjauan sampai tombol keputusan dapat dipakai, tiga kali muat dingin (cache peramban dikosongkan)                                                                                                                                                                                                                                     | Tanpa pembatasan: 177, 205, 201 ms (median 201 ms). Profil "Slow 4G" ala Lighthouse (jeda 150 ms, 1,6 Mbit/detik turun, 0,75 Mbit/detik naik): 1.733, 1.732, 1.784 ms (median 1.733 ms). Server lokal dan hangat, jadi ini batas bawah, dan profil itu rujukan terbitan, bukan sasaran |

**Temuan yang diperbaiki di irisan ini.** Pada pengujian pertama, TST-037-1 gagal pada server nyata: lebar halaman 380 piksel pada layar 360. Penyebabnya bukan layar SSK tetapi kerangka admin hulu: `.admin-user-menu` memakai `flex: none`, sehingga gugus akun (avatar, nama, baris peran) tidak pernah menyusut dan baris peran, yang sudah diberi elipsis, tidak pernah memakainya. Topbar menjadi 20 piksel lebih lebar daripada layar untuk pengguna dengan satu peran. Suite mock tidak melihatnya karena harness-nya tidak memuat kerangka admin. Perbaikannya dua deklarasi di `apps/cms/src/styles/admin.css` (`.admin-user-menu` boleh menyusut, `.admin-account-link` `min-width: 0`) dan tercatat di [penyimpangan-hulu.md](penyimpangan-hulu.md). Itu mengubah berkas hulu; pemilik dapat memilih mengusulkannya ke hulu atau menggantinya.

### Yang tidak dibuktikan oleh uji ini

- **Ponsel nyata.** Emulasi tidak menunjukkan papan ketik layar yang menutupi kolom alasan, GPU lambat, bilah alamat, atau jaringan kantor sebenarnya. Pemeriksaan di ponsel nyata adalah langkah pemilik.
- **Keberhasilan tugas pada uji usabilitas** (ukuran REQ-037): belum dilakukan ([ux.md](ux.md), bahan K/02).
- Hanya UI-01 dan UI-07 yang diperiksa pada server nyata di irisan ini; layar lain di 360 piksel diperiksa di suite mock, yang tidak memuat kerangka admin.
- Waktu itu aplikasinya tersambung sebagai superuser basis data. Sejak #303, leg `e2e-ssk` memakai peran `awcms_app`, jadi aturan akses per baris ikut berlaku.

## Langkah pemilik dan operator

1. **Staging:** jalankan `ssk:load` hanya setelah pemilik memilih jendelanya. Alat ini sengaja menolak alamat selain loopback; pengukuran di staging dilakukan operator dengan pembangkit beban terpisah dan data sintetis, dan hasilnya dicatat di dokumen ini sebagai tabel baru bertanggal.
2. **Ponsel nyata:** minimal satu ponsel Android baru dan satu yang lama, pada jaringan kantor, membuka UI-01 dan UI-07 dan memutuskan satu ST sintetis. Catat apa yang terlihat (papan ketik menutupi kolom alasan? tombol terjangkau?) dan lampirkan tangkapan layar bila boleh.
3. **Angka sasaran** yang masih `(ditetapkan pemilik; belum ditetapkan)`: waktu muat di ponsel, laju galat yang dapat diterima pada beban puncak, dan batas pengguna serentak.

## Changelog

### 2026-12-25 - v0.3.1

- Ekspor keluar dan pemeriksaannya pada lima tahun data: memori, waktu, dan wadah berbatas, sebelum dan sesudah #314.

### 2026-12-25 - v0.3.0

- Lima tahun data, sebelum dan sesudah #308, dua kali masing-masing. Angka lima tahun dari v0.2.0, satu jalan dengan 38 bacaan, diganti.
- `ssk:load` mengukur sepuluh bacaan lagi bagi kepala dan penyetuju akhir.

### 2026-12-25 - v0.2.0

- Hasil pada satu tahun data (4.300 ST), sebelum dan sesudah perbaikan #307, dan pada lima tahun data (NFR-01).
- Cara mengulang: aplikasi tersambung sebagai `awcms_app`, dan `ssk:load` menerima `--history` dan `--each`.
- Koreksi: angka 18 Desember 2026 diukur dengan sambungan superuser, jadi tanpa waktu aturan akses per baris.

### 2026-12-18 - v0.1.0

- Dokumen awal (S1/23, isu #200): alat `bun run ssk:load`, spesifikasi `admin-ssk-mobile.e2e.ts`, satu jalan pengukuran lokal, dan temuan topbar kerangka admin.
