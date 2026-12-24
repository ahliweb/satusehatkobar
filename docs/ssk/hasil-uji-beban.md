# Hasil uji beban dan pemakaian di ponsel

## Metadata

- Version: `v0.2.0`
- Last updated: `2026-12-25`
- Changeset: `Hasil pada satu tahun data, sebelum dan sesudah #307, dan pada lima tahun data; pilihan baru pada alatnya (NFR-01). Sebelumnya: Dokumen awal (S1/23): alat uji beban ssk:load, spesifikasi e2e admin-ssk-mobile.e2e.ts, angka terukur secara lokal, temuan topbar 20 piksel terlalu lebar pada layar 360 piksel, dan langkah pemilik untuk staging dan ponsel nyata.`

Dokumen ini mencatat **pengukuran**, bukan klaim. Semua angka berasal dari satu mesin, dengan aplikasi, PostgreSQL, dan pembangkit beban di mesin yang sama. Angka ini **bukan kapasitas staging atau produksi**. NFR-01 menyebut "uji beban di staging" sebagai cara mengukur ([blueprint.md](blueprint.md) bagian 6); pengukuran di staging adalah langkah operator di bagian "Langkah pemilik dan operator" di bawah, dan belum dilakukan.

**Ringkasnya:** pada satu tahun data (4.300 ST), setiap bacaan layar SSK yang diukur selesai di bawah 500 ms sesudah perbaikan #307; sebelumnya 8 dari 38 tidak. Pada lima tahun data (20.000 ST), lima bacaan kepala dan penyetuju akhir di lembaga tersibuk masih melewatinya (#308).

## Apa yang diukur dan terhadap apa

- **NFR-01** (OD-12, ditetapkan pemilik 17 Desember 2026): p95 waktu jawab API baca 500 ms pada 200 pengguna aktif. Hanya angka ini yang menjadi sasaran. Laporan tidak menyatakan lulus atau gagal pada tahap yang bukan beban yang disepakati.
- **REQ-037** (TST-037-1, TST-037-2): dapat dipakai di ponsel pada lebar 360 piksel tanpa gulir mendatar, dan dapat diputuskan hanya dengan papan ketik. Ukurannya menurut spesifikasi adalah "keberhasilan tugas pada uji usabilitas di ponsel"; uji usabilitas itu pekerjaan pemilik (K/02) dan belum dilakukan.
- **Waktu muat di ponsel:** tidak ada angka sasaran yang diputuskan. Nilainya `(ditetapkan pemilik; belum ditetapkan)`; yang tercatat hanya angka terukur.

## Cara mengulang

Semuanya hanya terhadap build lokal dan basis data sekali pakai milik sendiri. Alat uji menolak alamat yang bukan loopback dan basis data yang bukan lokal, tanpa tombol untuk melonggarkannya.

```bash
# 1. PostgreSQL sekali pakai (contoh), lalu migrasi dan build di apps/cms
docker run -d --name ssk-uji --cpus=1 -e POSTGRES_USER=awcms -e POSTGRES_PASSWORD=<sandi-lokal> \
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

# 4. Uji ponsel (butuh E2E_TENANT_ID dari tenant yang sama)
E2E_BASE_URL=http://127.0.0.1:4390 E2E_TENANT_ID=<id> \
  bun --bun playwright test --project=write --no-deps tests/e2e/admin-ssk-mobile.e2e.ts
```

`bun run ssk:load` menyemai 20 lembaga (UPTD laboratorium sintetis), masing-masing dengan satu kepala, satu penyetuju akhir, satu operator surat, dan tujuh pegawai: tepat 200 pengguna aktif. Ia lalu menulis 15 ST per lembaga lewat API sebenarnya (buat, isi, ajukan, putuskan, terbitkan), supaya bacaan bertemu baris dalam setiap keadaan: menunggu kepala, menunggu penyetuju akhir, disetujui, terbit. Semua nama sintetis ("Pegawai Contoh ...").

Dua pilihan menambah isi dan ketelitiannya (#307):

- `--history <n>` menambah `n` ST selesai dari setahun terakhir, separuhnya di lembaga pertama. Setiap ST itu salinan ST yang terbit lewat API beserta putaran, langkah, keputusan, surat, dan nomornya, dengan empat pelaksana dan satu pindaian bersih; separuhnya berbiaya dan tiga dari lima berasal dari agenda. Sesudahnya hanya tabel yang bertambah yang dianalisis, seperti yang dilakukan autovacuum. Tanpa pilihan ini tidak ada riwayat.
- `--each <n>` (bawaan 20) mengukur setiap bacaan di lembaga pertama satu per satu, sebelum tahap bebannya, untuk enam pembaca: pegawai, kepala, penyetuju akhir, operator surat, admin lembaga, dan auditor.

Aplikasinya harus tersambung sebagai `awcms_app`. Dengan sambungan superuser, aturan akses per baris tidak berlaku, jadi waktunya tidak ikut terukur.

Beban dibangkitkan **terbuka** (arrival tetap per detik, tidak menunggu jawaban) dengan tiga tahap yang berasal dari [system-design.md](system-design.md) bagian 6: jam tersibuk (1,5 per detik), lonjakan sepuluh kali (15 per detik), dan sepuluh kali lonjakan (150 per detik, batas yang diperkirakan di sana). Tiap kedatangan memilih satu dari 200 pengguna dan satu bacaan yang boleh dilakukan perannya. **Bobot campuran bacaan adalah penilaian, bukan hasil ukur**: pegawai membaca daftar dan detail STnya sendiri, pejabat membaca antrean dan detail, operator surat membaca buku nomor dan dokumen. Hanya bacaan yang sah menurut cakupan yang dipilih, supaya 404 dari cakupan tidak ikut terhitung sebagai waktu jawab layar.

## Hasil pada satu dan lima tahun data

Diukur 25 Desember 2026, 01.37 sampai 01.56 WIB. "Sebelum" adalah build dari commit `e234bb950`; "sesudah" adalah build yang sama ditambah perubahan #307. Pemanasan 10 detik tidak dihitung. Setiap keadaan dijalankan sekali, jadi sebaran antar jalan belum diketahui.

- **Mesin:** 4 CPU logis (Intel Xeon E-2324G), RAM 15 GiB, Bun 1.4.5, dipakai bersama pekerjaan lain dengan beban rata-rata 22 sampai 44. Aplikasi dan pembangkit beban di mesin yang sama.
- **Basis data:** PostgreSQL 18.7 dalam kontainer yang dibatasi 2 CPU, dengan setelan bawaan. Aplikasi tersambung sebagai `awcms_app`.
- **Isi, satu tahun:** 4.300 ST, 8.600 langkah persetujuan, 8.300 keputusan, dan 4.040 surat, mengikuti perkiraan 4.000 ST per tahun di [system-design.md](system-design.md) bagian 6.
- **Isi, lima tahun:** 20.000 ST, 40.000 langkah, 39.700 keputusan, dan 19.740 surat.
- Separuh riwayatnya milik satu lembaga. Riwayat tidak menambah pegawai atau peristiwa audit; peristiwa audit tidak dibaca layar SSK mana pun.

### Beban campuran

| Data       | Kode    | Tahap                   | Terjadwal | Berhasil | p50      | p95      | Maks       |
| ---------- | ------- | ----------------------- | --------- | -------- | -------- | -------- | ---------- |
| satu tahun | sebelum | jam tersibuk, 1,5/detik | 90        | 90       | 50,1 ms  | 137,8 ms | 2.519,7 ms |
| satu tahun | sesudah | jam tersibuk, 1,5/detik | 90        | 90       | 33,6 ms  | 83,3 ms  | 158,8 ms   |
| satu tahun | sebelum | lonjakan, 15/detik      | 450       | 429      | 257,6 ms | 2.261 ms | 11.358 ms  |
| satu tahun | sesudah | lonjakan, 15/detik      | 450       | 450      | 43,4 ms  | 112 ms   | 251,8 ms   |
| lima tahun | sesudah | jam tersibuk, 1,5/detik | 90        | 90       | 64,5 ms  | 243,7 ms | 507,6 ms   |
| lima tahun | sesudah | lonjakan, 15/detik      | 450       | 450      | 96,6 ms  | 442,8 ms | 1.450,2 ms |

Yang tidak berhasil dijawab 503, karena antrean kerja interaktif sudah penuh. Pada tahap 150 per detik dengan satu tahun data, 397 dari 4.500 permintaan terlayani sebelum perbaikan dan 1.453 sesudahnya, atau sekitar 47 per detik. Karena ada galat, p95 tahap itu tidak dibandingkan dengan sasaran.

### Setiap bacaan, satu per satu

Dua puluh kali per bacaan, tanpa beban lain dari alat uji, di lembaga yang memiliki separuh riwayatnya. Angkanya p50 / p95 dalam milidetik.

| Pembaca         | Bacaan                      | Satu tahun, sebelum | Satu tahun, sesudah | Lima tahun, sesudah |
| --------------- | --------------------------- | ------------------- | ------------------- | ------------------- |
| pegawai         | cari pegawai                | 2.119 / 2.203       | 35 / 44             | 37 / 41             |
| kepala          | antrean persetujuan         | 2.268 / 2.393       | 154 / 179           | 615 / 690           |
| kepala          | daftar ST                   | 77 / 103            | 78 / 96             | 270 / 386           |
| kepala          | detail ST                   | 525 / 572           | 109 / 123           | 425 / 484           |
| kepala          | jejak ST                    | 602 / 628           | 165 / 182           | 779 / 950           |
| penyetuju akhir | antrean persetujuan         | 107 / 122           | 96 / 129            | 478 / 525           |
| penyetuju akhir | daftar ST                   | 84 / 120            | 88 / 145            | 267 / 417           |
| penyetuju akhir | detail ST                   | 549 / 577           | 109 / 159           | 349 / 521           |
| penyetuju akhir | jejak ST                    | 637 / 761           | 159 / 192           | 657 / 779           |
| admin lembaga   | cari di daftar jabatan      | 2.262 / 2.483       | 59 / 73             | 61 / 106            |
| admin lembaga   | jabatan yang belum tercatat | 2.373 / 2.554       | 103 / 123           | 106 / 130           |

Ke-27 bacaan lainnya selesai di bawah 300 ms (p95) pada ketiga pengukuran. Pada satu tahun data, delapan bacaan melewati 500 ms sebelum perbaikan dan tidak satu pun sesudahnya. Pada lima tahun data, lima bacaan kepala dan penyetuju akhir masih melewatinya, dan pada tahap lonjakan antrean persetujuan mencapai p95 1.076 ms. Sebabnya dicatat di #308.

### Penyebab dan perbaikannya

- **Kompilasi JIT.** PostgreSQL mengompilasi kueri yang perkiraan biayanya melewati sebuah batas. Aturan akses setiap tabel SSK membaca tabel SSK lain yang juga beraturan, dan semuanya masuk ke perkiraan itu. Kueri yang selesai dalam puluhan milidetik karena itu lebih dulu dikompilasi selama sekitar dua detik. Transaksi SSK sekarang mematikan JIT untuk dirinya sendiri; setelan server tidak disentuh.
- **Pencarian pegawai.** Di balik aturan akses, PostgreSQL mengira sebuah nama hanya cocok dengan satu orang, dan tabel kantor yang kecil, yang tidak pernah dianalisis sendiri, dikira berisi satu baris. Ia lalu memasangkan setiap pegawai dengan setiap kantor, dan membaca semua pegawai sekali lagi untuk setiap pasangan. Kuerinya sekarang menentukan dulu siapa yang ada di halaman hasilnya; nama unit dan jabatan baru digabungkan sesudah itu.

Siapa yang melihat apa tidak berubah. Uji integrasi `ssk-read-volume-db` menjaga keduanya dengan memeriksa setelan JIT dan menghitung baris yang dibaca, bukan waktunya, sehingga hasilnya tidak bergantung pada kesibukan mesin.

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
- Beban saat pemindai berkas, pekerja, dan cadangan berjalan.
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

### 2026-12-25 - v0.2.0

- Hasil pada satu tahun data (4.300 ST), sebelum dan sesudah perbaikan #307, dan pada lima tahun data (NFR-01).
- Cara mengulang: aplikasi tersambung sebagai `awcms_app`, dan `ssk:load` menerima `--history` dan `--each`.
- Koreksi: angka 18 Desember 2026 diukur dengan sambungan superuser, jadi tanpa waktu aturan akses per baris.

### 2026-12-18 - v0.1.0

- Dokumen awal (S1/23, isu #200): alat `bun run ssk:load`, spesifikasi `admin-ssk-mobile.e2e.ts`, satu jalan pengukuran lokal, dan temuan topbar kerangka admin.
