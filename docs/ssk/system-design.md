# Rancangan sistem

## Metadata

- Version: `v0.1.15`
- Last updated: `2026-12-25`
- Changeset: `Bagian 5 dan 6: permintaan menyebut ST yang dituju, dan yang tersisa sesudah bertahun-tahun (NFR-01, #308). Sebelumnya: Bagian 5 dan 6: JIT mati selama transaksi SSK, dan yang terukur pada satu tahun data (NFR-01, #307). Sebelumnya: Lapis API: cakupan agenda seorang pejabat juga mengikuti register pejabat (OD-31, #292). Sebelumnya: Bagian 9: berkas surat yang dicabut tidak dihitung menunggu (REQ-027, #290). Sebelumnya: Bagian 4.4: pindaian ST yang bersih juga menandatangani ST-nya (REQ-027, #288). Sebelumnya: Bagian 4.5: isi Beranda (REQ-082, #283). Sebelumnya: Bagian 1, 4.4, dan 7: pindaian di bucket privat, dan urutan unggah menurut kode (ADR-SSK-0015). Sebelumnya: Bagian 1, 4.4, 7, dan 10: pemindai clamd menurut kode (ADR-SSK-0008). Sebelumnya: Bagian 1: ekspor keluar sebagai komponen dengan peran basis data sendiri (ADR-SSK-0016). Sebelumnya: Bagian 3 dan 8: S1 sudah dibangun dan staging sudah dipasang; pernyataan lama dikoreksi. Sebelumnya: Bagian 10: batas memori dan jam cadangan ditulis sebagai langkah operator di runbook-operasi.md (S1/26); nilainya tetap menunggu pemilik. Sebelumnya: Bagian 9 dan 10: metrik S1 ada (S1/25), keadaan nyata tiap baris, celah kesiapan dan metrik. Sebelumnya: Bagian 3: kerangka modul, izin, dan dua lapis otorisasi dibangun (S1/01). Sebelumnya: Pemantauan: batas tunggu bawaan 2 hari kerja (OD-07). Sebelumnya: Bagian 8: alamat lingkungan ssk.dinkes.top dan ssk-staging.dinkes.top beserta variabel yang diisi saat pemasangan. Sebelumnya: versi awal: komponen, alur, transaksi, akses mitra, TTE, SRIKANDI, kapasitas, kegagalan, dan celah platform.`

Dokumen ini menjelaskan bagaimana slice S1, E1, dan E2 dibangun dan dijalankan. Tujuan dan batasnya ada di [blueprint.md](blueprint.md), tabelnya di [data-model.md](data-model.md), aturannya di [algoritma.md](algoritma.md). **Slice S1 sudah dibangun (S1/01 sampai S1/26); E1, E2, dan T1 belum.** Keadaan nyata tiap bagian ada di [status.md](status.md). Yang ditandai "platform" sudah ada di repo ini dan sudah diperiksa di kodenya.

## 1. Ringkasan

| Keputusan | Pilihan | Alasan singkat |
| --- | --- | --- |
| Bentuk | Satu aplikasi, satu modul `ssk`, satu PostgreSQL | Agenda, ST, nomor, dan keputusan berubah bersama dalam satu transaksi |
| Kebenaran | Baris di PostgreSQL | Tidak ada cache untuk data ST |
| Pekerjaan lambat | Pekerja terjadwal, di luar permintaan | Pemindaian dan notifikasi tidak menahan pengguna |
| Berkas | Objek privat, hanya lewat aplikasi | Setiap unduhan diperiksa izinnya |
| Skala | Satu server cukup pada asumsi sekarang | Lihat §6 |

Yang sulit di sistem ini bukan jumlah pengguna. Yang sulit adalah dua orang bertindak pada saat yang sama atas nomor, isi, atau pegawai yang sama.

## 2. Komponen

```mermaid
flowchart TB
    U[Peramban pegawai] -->|HTTPS| P[Proksi TLS<br/>milik server]
    M[Ponsel mitra wilayah<br/>slice E1] -->|HTTPS| P
    P --> C
    subgraph Host[Server aplikasi]
        C[cms<br/>Astro SSR di Bun<br/>admin dan API]
        J[jobs<br/>pekerja terjadwal]
        E[jobs-dedicated<br/>ekspor keluar, manual]
        S[storefront<br/>situs publik statis]
        V[clamd<br/>pemindai, BARU]
        DB[(PostgreSQL 18)]
    end
    P --> S
    C -->|awcms_app| DB
    J -->|awcms_worker| DB
    E -->|awcms_ssk_export| DB
    C -->|unggah, unduh| O[(Objek privat)]
    J -->|baca berkas| O
    E -->|baca berkas| O
    J --> V
    J -.->|opsional| W[Web Push]
    C -.->|slice E2| X[Esign Client Service<br/>milik Diskominfo]
    J -.->|slice E2, bila ada antarmukanya| Y[SRIKANDI]
    B[backup, offsite-copy,<br/>restore-drill] --> DB
    B --> R[(Cadangan terenkripsi<br/>di luar server)]
```

Diagram menunjukkan bahwa hanya proksi yang terbuka ke jaringan; database, pemindai, dan objek tidak dapat dicapai dari peramban.

| Komponen | Tugas | Status |
| --- | --- | --- |
| `cms` | Layar admin, API, pemeriksaan izin, transaksi | Platform |
| `jobs` | Pekerjaan terjadwal, satu instans per nama lewat kunci advisori | Platform |
| `jobs-dedicated` | Ekspor keluar satu tenant, dijalankan operator dengan peran basis data yang hanya dibuka selama ekspor | Layanannya platform; ekspornya ada ([ADR-SSK-0016](adr/0016-ekspor-keluar-memuat-biaya-dan-nip.md)) |
| PostgreSQL | Data, RLS, batasan, trigger, outbox | Platform |
| Penyimpanan objek privat | Pindaian PDF, dengan kunci terpisah untuk `cms` dan pekerjaan latar | Adaptor dan override compose ada, bucketnya **belum dibuat** ([ADR-SSK-0015](adr/0015-penyimpanan-objek-privat.md)) |
| `clamd` | Memindai pindaian; hanya `jobs` yang satu jaringan dengannya | Adaptor dan layanan compose ada, **belum dipasang** ([ADR-SSK-0008](adr/0008-pemindaian-pindaian.md)) |
| `backup`, `offsite-copy`, `restore-drill` | Cadangan terenkripsi dan latihannya | Platform |
| Proksi TLS | Sertifikat, pengalihan ke HTTPS | Disediakan server; belum dipilih |

## 3. Isi modul `ssk`

```mermaid
flowchart LR
    R[Rute API dan layar admin] --> A[application<br/>satu berkas per operasi]
    A --> D[domain<br/>aturan murni, tanpa I/O]
    A --> I[infrastructure<br/>SQL dan objek]
    A --> X[port modul lain]
    X --> IA[identity_access]
    X --> HR[hr_workforce]
    X --> TA[tenant_admin]
    X --> LG[logging]
    A --> OB[domain_event_runtime<br/>outbox]
```

Diagram menunjukkan arah ketergantungan: aturan domain tidak mengenal database, dan modul lain hanya dicapai lewat port-nya.

- **domain** berisi ALG-001 sampai ALG-011 sebagai fungsi murni. Ujinya tidak memerlukan database.
- **application** membuka transaksi, memeriksa izin dan cakupan, memanggil domain, menulis, lalu mencatat audit.
- **infrastructure** berisi kueri. Tidak ada kueri di rute atau layar.

### Yang sudah dibangun (kerangka S1/01)

Kerangka modul ada di `apps/cms/src/modules/ssk/` (peta kodenya di README modul): sepuluh tabel `awcms_ssk_*` (migrasi 9001), izin `ssk.duty_orders.read` (9000; izin lain disemai slice yang membangun operasinya, karena platform mengharuskan seed, deskriptor, dan penjaga sama), kebijakan dan pemicu (9002), tiga rute baca `/api/v1/ssk/duty-orders`, dan uji unit serta uji basis data. Kerangka itu kini diperluas oleh slice S1/02 sampai S1/26 (penulisan, alur persetujuan, penomoran, dokumen, layar, ekspor, metrik, dan bootstrap); daftar per slice ada di [status.md](status.md).

Otorisasi bekerja di dua lapis yang memutuskan pertanyaan yang sama, "ST mana yang boleh dibaca aktor ini":

- **API.** Peran tenant bernama `ssk_<id peran>` diubah menjadi cakupan (`all`, `unit` beserta turunannya dalam satu lembaga, `own`, `step`, `duty_order`) menurut `access.yaml`. Pada agenda, peran `pejabat` juga menjangkau unit yang sedang ia pimpin menurut register pejabat (ALG-007 butir 7). Setiap kueri dipersempit ke cakupan itu. Id di luar cakupan dijawab 404 yang sama dengan id yang tidak ada, dan dicatat di audit tanpa nama atau NIP.
- **Basis data.** Cakupan yang sama ditulis sebagai pengaturan lokal-transaksi dan dibaca kebijakan RLS (`FORCE`). Tanpa aktor, tabel mengembalikan nol baris. Pemicu menegakkan hal yang tidak bisa dilakukan kebijakan: peristiwa, putaran, dan keputusan hanya-tambah; pemisahan tugas SOD-01 sampai SOD-04; hash isi putaran; pengangkatan pejabat yang aktif.

Uji TST-033-1, TST-033-2, TST-036-1, dan TST-036-2 menjalankan keduanya terhadap PostgreSQL nyata. Penyimpangan dari rancangan: tabel `awcms_ssk_approval_steps` memuat salinan `duty_order_id` supaya kebijakan memeriksa langkah tanpa memutar lewat tabel putaran (dicatat di [katalog model data](katalog/model-data.md), dari `spec/data-model.yaml`). Aturan retensi belum ditetapkan (OD-09), jadi tidak ada yang menghapus tabel itu.

## 4. Alur yang menentukan

### 4.1 Mengajukan ST

```mermaid
sequenceDiagram
    autonumber
    participant B as Peramban
    participant C as cms
    participant D as PostgreSQL
    B->>C: POST submit, Idempotency-Key, rowVersion
    C->>D: BEGIN, konteks tenant, klaim kunci idempotensi
    C->>D: kunci baris ST FOR UPDATE, cocokkan versi
    C->>D: kunci advisori tiap pelaksana, urut ID
    C->>D: periksa bentrok tanggal
    C->>D: baca kebijakan dan pejabat yang berlaku
    C->>D: tulis putaran, langkah, status, outbox, audit
    C->>D: COMMIT
    C-->>B: 200 putaran dan langkah
```

Diagram menunjukkan bahwa pemeriksaan bentrok terjadi setelah semua pelaksana dikunci, sehingga dua ST yang diajukan bersamaan tidak sama-sama lolos.

### 4.2 Memutuskan

```mermaid
sequenceDiagram
    autonumber
    participant B as Pejabat
    participant C as cms
    participant D as PostgreSQL
    B->>C: POST decision, sidik jari isi yang dilihat
    C->>D: BEGIN, kunci baris ST lalu langkah
    alt putaran sudah berganti
        C-->>B: 409 STALE_ROUND
    else bukan pejabat, pembuat, atau pelaksana
        C-->>B: 403 dengan alasan
    else sah
        C->>D: sisipkan keputusan (unik per langkah dan per orang)
        C->>D: buka langkah berikutnya atau setujui ST
        C->>D: outbox, audit, COMMIT
        C-->>B: 200 jabatan berikutnya
    end
```

Diagram menunjukkan bahwa keputusan ditolak bila isi yang dilihat pejabat bukan lagi isi yang berlaku.

### 4.3 Menerbitkan

Satu transaksi: kunci ST, pastikan penerbit SPD terdaftar, kunci pencacah nomor, naikkan nilainya, tulis nomor, cuplikan, sidik jari, dan dokumen. Gagal di titik mana pun membatalkan semuanya, termasuk nomornya. Karena itu tidak ada nomor yang hilang dan tidak ada dokumen tanpa nomor.

### 4.4 Mengunggah pindaian

```mermaid
sequenceDiagram
    autonumber
    participant B as Operator
    participant C as cms
    participant O as Objek privat
    participant D as PostgreSQL
    participant J as jobs
    participant V as clamd
    B->>C: POST PDF, dibaca dengan batas 10 MB
    C->>D: periksa izin, status, dan SHA-256 (transaksi pertama)
    C->>O: simpan di kunci acak, tanpa menimpa
    C->>D: periksa ulang, catat berkas, scan_status pending (transaksi kedua)
    C-->>B: 201, sedang diperiksa
    J->>D: baca yang pending, terbaru lebih dulu
    J->>O: baca berkas, cocokkan SHA-256
    J->>J: periksa struktur PDF
    J->>V: pindai
    alt bersih
        J->>D: clean, dokumen menjadi signed, dan ST-nya bila itu pindaian ST (kunci baris, baca ulang)
    else terinfeksi, berisi skrip, atau bukan PDF
        J->>D: rejected, dokumen tetap issued
    else tanpa jawaban pasti
        J->>J: tetap pending, ditanyakan lagi pada jalan berikutnya
    end
```

Diagram menunjukkan bahwa dokumen dan ST-nya baru dianggap ditandatangani setelah pindaiannya lolos, dan tidak ada panggilan ke luar yang terjadi di dalam transaksi database.

Bila pemeriksaan ulang menolak, objeknya dihapus lagi. Bila prosesnya mati atau sambungannya putus sebelum itu, objeknya tinggal tanpa catatan dan tidak pernah dilayani. Pembersih terjadwalnya belum ada; cara menemukannya ada di [penerapan.md](penerapan.md) bagian 12.

### 4.5 Memberi tahu

Penanda tugas di Beranda **bukan** pesan tersimpan. Ia kueri atas keadaan sekarang: langkah persetujuan yang sedang aktif, agenda usulan, ST dan agenda yang dikembalikan, dan ST yang siap terbit (REQ-022, REQ-082). Jadi ia selalu benar dan tidak memerlukan pengiriman. Notifikasi perangkat bersifat tambahan: peristiwa di outbox diproses setiap menit, menulis satu baris ke antrean `push_delivery`, dan dikirim di luar transaksi. Keterlambatannya sampai sekitar dua menit tidak memengaruhi siapa pun yang membuka aplikasi.

### 4.6 Mitra membaca jadwal (slice E1)

```mermaid
sequenceDiagram
    autonumber
    participant B as Ketua RT
    participant C as cms, rute external
    participant D as PostgreSQL
    B->>C: GET external/schedules
    C->>D: konteks tenant, baca akses mitra milik sesi
    alt akses tidak berlaku hari ini
        C-->>B: 403
    else berlaku
        C->>D: jadwal yang jalurnya cocok (ALG-008)
        D-->>C: kolom ringkasan saja
        C-->>B: 200, tanpa data internal
    end
```

Diagram menunjukkan bahwa wilayah pembaca berasal dari database, bukan dari permintaannya.

- Pencocokan memakai indeks `(tenant_id, scope_path text_pattern_ops)`. Leluhur paling banyak enam nilai dan dicari sebagai daftar; turunan dicari sebagai awalan `jalur + "."`. Titik di akhir mencegah `RT01` cocok dengan `RT010`.
- Kueri rute external hanya menyentuh lima tabel E1 dan nama unit. Modul menolak impor repositori ST dari direktori external; uji arsitektur memeriksanya.
- Membatalkan agenda menarik jadwalnya dalam transaksi yang sama. Urutan kuncinya agenda, lalu pembagian.
- Jawaban memakai `no-store`. Ponsel yang dipinjamkan tidak menyimpan jadwal setelah keluar.

### 4.7 Tanda tangan elektronik dan SRIKANDI (slice E2)

Alurnya ada di [integrasi.md](integrasi.md) bagian 3. Yang menentukan bagi rancangan sistem:

- Panggilan ke Esign Client Service terjadi **di antara** dua transaksi pendek. Transaksi pertama mencatat `signing`, transaksi kedua mencatat hasilnya. Batas tunggunya 60 detik.
- Panggilan itu dilakukan `cms`, bukan pekerja, karena OTP hanya berlaku sebentar dan tidak boleh masuk antrean.
- Paling banyak empat tanda tangan serentak per server, dengan pemutus arus yang terbuka setelah lima kegagalan berturut-turut. Layanan yang lambat tidak boleh menghabiskan koneksi.
- SRIKANDI `api` sebaliknya dikerjakan pekerja dari outbox, karena tidak ada orang yang menunggu dan tidak ada rahasia pribadi di dalamnya.
- Alamat kedua layanan berasal dari konfigurasi server yang diperiksa saat mulai: hanya HTTPS, dan host-nya harus ada di daftar izin.

## 5. Transaksi, kunci, dan pengulangan

Tingkat isolasi `READ COMMITTED`. Ketepatan dijaga kunci dan batasan unik, bukan oleh tingkat isolasi yang lebih tinggi.

| Operasi | Kunci, menurut urutan | Penjaga terakhir | Kelas kerja |
| --- | --- | --- | --- |
| Ubah draf | baris ST | `row_version` | `interactive` |
| Ajukan | ST, advisori pelaksana urut ID | unik `(duty_order_id, round_no)` | `critical_transaction` |
| Putuskan | ST, langkah | unik per langkah; unik per orang per putaran | `critical_transaction` |
| Terbitkan | ST, pencacah nomor | unik `(sequence_id, value)` | `critical_transaction` |
| Cabut | ST, dokumen, nomor | transisi satu arah | `critical_transaction` |
| Tetapkan pejabat | advisori per jabatan | batasan `EXCLUDE` rentang waktu | `interactive` |
| Pindai | baris berkas, `SKIP LOCKED` | status satu arah | `background_sync` |
| Tandatangani | dokumen, permintaan tanda tangan; dua transaksi pendek | unik satu permintaan aktif per dokumen | `critical_transaction` |
| Catat nomor SRIKANDI | antrean, dokumen | unik `external_number` dan buku nomor | `critical_transaction` |
| Bagikan atau tarik jadwal | agenda, pembagian | unik satu pembagian aktif per agenda | `interactive` |
| Beri akses mitra | advisori per akun | batasan `EXCLUDE`; trigger SOD-08 | `interactive` |

**Urutan kunci selalu ST lebih dulu.** Dua operasi yang mengunci sumber sama dengan urutan sama tidak dapat saling menunggu tanpa akhir. Kunci advisori pelaksana diurutkan menurut ID dengan alasan yang sama.

**Pengulangan aman.** Setiap tulis membawa `Idempotency-Key`. Permintaan ulang dengan isi sama menerima jawaban pertama; isi berbeda menerima 409. Pengguna yang menekan tombol dua kali karena jaringan lambat tidak membuat dua ST atau dua nomor.

**Tanpa kompilasi JIT.** Setiap transaksi yang membuka konteks pelaku SSK mematikan kompilasi JIT PostgreSQL untuk transaksi itu (#307). Aturan akses per baris membaca tabel SSK lain yang juga beraturan, sehingga perkiraan biaya kuerinya melewati batas JIT. Pada satu tahun data, p95 antrean persetujuan seorang kepala 2,4 sampai 3,3 detik dengan JIT dan 0,3 detik tanpanya. Setelan server tidak disentuh.

**Permintaan menyebut apa yang dituju.** Aturan akses mencocokkan setiap baris dengan daftar ID ST yang dibawa konteks pelaku. Untuk seorang pejabat, sesudah beberapa tahun, isinya ribuan ST yang pernah ia tangani, dan PostgreSQL menelusurinya sekali lagi untuk setiap aturan di sebuah kueri (#308). Karena itu permintaan tentang satu ST atau satu langkah hanya membawa ID ST itu, dan antrean persetujuan hanya ST yang langkahnya terbuka. Daftar ST menentukan dulu ST mana yang ada di halamannya, lalu membaca isinya dengan ID halaman itu saja. Penyempitan ini hanya dapat mengurangi ID yang dibawa; yang boleh dilihat tetap ditentukan aturan yang sama.

## 6. Kapasitas

Beban di bawah berasal dari asumsi konsep lama (OD-12), **bukan pengukuran**.

| Besaran | Hitungan | Hasil |
| --- | --- | --- |
| Dokumen per hari kerja | 10.000 : 240 | sekitar 42 |
| ST per hari | 2,5 dokumen per ST | sekitar 17 |
| Permintaan per hari | 200 pengguna x 100, ditambah 17 ST x 60 | sekitar 21.000 |
| Jam tersibuk | 25% dari sehari | 1,5 per detik |
| Lonjakan sesaat | 10 kali jam tersibuk | 15 per detik |
| Koneksi database saat lonjakan | 15 x 0,05 detik | kurang dari 1 |
| Pindaian per tahun | 10.000 x 1,5 MB | 15 GB |
| Baris database per tahun | 4.000 ST x 56 baris | 224.000, kurang dari 1 GB |

Platform menyediakan 8 koneksi serentak untuk kerja interaktif dan 10 untuk transaksi penting. Pada lonjakan di atas, yang terpakai kurang dari satu. Satu server dengan 4 vCPU, RAM 12 GB, dan disk 200 GB cukup sebagai titik awal; 4 GB di antaranya untuk pemindai. Angka ini diuji di staging sebelum dipakai.

**Yang sudah terukur, di mesin kerja dan bukan di staging** ([hasil-uji-beban.md](hasil-uji-beban.md)): lonjakan 15 permintaan per detik dijawab tanpa penolakan, dengan p95 112 dan 211 ms pada satu tahun data dan 303 dan 255 ms pada lima tahun, masing-masing dua jalan.

**Tambahan E1.** Jumlah RT di kabupaten belum diketahui. Dengan andaian 1.000 akun yang masing-masing membuka jadwal dua kali seminggu dan lima permintaan per kunjungan, tambahannya sekitar 1.400 permintaan per hari, atau kurang dari 10% beban di atas. Yang bertambah berarti adalah pekerjaan admin mengelola akun, bukan beban server.

### Yang lebih dulu habis bila beban naik

1. **Penyimpanan pindaian**, terutama bila operator memindai berwarna. Tindakan: panduan 200 dpi hitam putih, batas 10 MB.
2. **Memori pemindai.** Tindakan: pindahkan ke server lain; hanya `jobs` yang memanggilnya.
3. **Antrean kerja interaktif**, pada sekitar 160 permintaan per detik dengan asumsi waktu database 50 milidetik, atau sekitar 10 kali lonjakan di atas. Pada satu tahun data di mesin kerja yang sibuk, antreannya sudah penuh ketika yang terlayani 31 sampai 47 per detik.
4. **Daftar ST, surat, dan buku nomor seorang pejabat**, karena permintaannya tetap membawa ID semua ST yang pernah ia tangani (#308). Pada lima tahun data p95-nya 212 sampai 436 ms. Di atas 20.000 ST per pejabat, yang tertua tidak tampil dan suratnya tidak dapat ia buka atau cabut. Batas ini tidak mengenai admin lembaga, operator surat, dan auditor.

Memecah aplikasi menjadi beberapa layanan tidak menyelesaikan satu pun dari keempatnya.

## 7. Kegagalan

| Yang gagal | Yang dilihat pengguna | Yang terjadi pada data | Pemulihan |
| --- | --- | --- | --- |
| Jaringan putus setelah Ajukan | Tidak tahu berhasil atau tidak | Utuh; satu ST | Tekan ulang, jawaban pertama dikembalikan |
| Database penuh atau macet | 503 dan waktu coba lagi | Tidak ada tulis sebagian | Pemutus arus platform membuka diri |
| `cms` mati | Tidak dapat dibuka | Transaksi yang berjalan batal | Docker menyalakan ulang |
| Penyimpanan objek mati | Unggah dan unduh pindaian gagal dengan pesan jelas | ST dan nomor tidak terpengaruh; pemindaian berhenti tanpa menolak berkas | Unggah ulang nanti |
| `clamd` mati | "Berkas masih diperiksa" | `pending` menumpuk, tidak ada yang lolos | Pekerjaan menanyakan lagi pada jalan berikutnya |
| Pekerja mati | Aplikasi tetap jalan; notifikasi dan pemindaian tertunda | Outbox menunggu | Peringatan umur antrean |
| Konsumen peristiwa galat | Tidak terlihat | Diulang 7 kali selama sekitar 64 menit, lalu ditahan | Diputar ulang oleh admin |
| Esign Client Service mati | "Dokumen Anda tidak berubah" dan pilihan kertas | Permintaan kembali `ready` atau `unknown` | Coba lagi, atau alihkan ke kertas |
| SRIKANDI mati | Antrean bertambah | Naskah SSK tetap sah dan tersimpan | Pekerja atau operator melanjutkan |
| Server hilang | Tidak dapat dibuka | Hilang sampai 24 jam | Pulihkan dari cadangan luar |
| Templat belum terbit | 409 saat menerbitkan | Tidak ada nomor terpakai | Admin menerbitkan templat |

Prinsipnya: yang belum pasti aman dianggap belum aman. Berkas yang belum dipindai tidak dapat diunduh, dan langkah tanpa pejabat tidak dilewati.

## 8. Penerapan

| Lingkungan | Alamat | Guna | Data |
| --- | --- | --- | --- |
| Lokal | `http://localhost:4321` | Pengembangan | Sintetis |
| Staging | `https://ssk-staging.dinkes.top` | UAT, uji beban, latihan pemulihan | Sintetis |
| Produksi | `https://ssk.dinkes.top` | Pilot lalu pemakaian penuh | Nyata |

Alamat produksi dan staging ditetapkan pemilik pada 17 Desember 2026. Sejak itu DNS dan staging sudah dipasang (17 Desember 2026, lihat [penerapan.md](penerapan.md)); **produksi belum dipasang**. DNS, sertifikat, dan pemasangan dikerjakan pemilik. Saat memasang, isi `APP_URL` di konfigurasi `apps/cms` (wajib dan tidak kosmetik: ia membentuk alamat panggil balik SSO, sehingga alamat yang salah merusak login) dengan alamat lingkungan itu, dan `AWCMS_BASE_URL` di konfigurasi root bila skrip bootstrap dijalankan terhadapnya. Bila Turnstile dinyalakan, `TURNSTILE_EXPECTED_HOSTNAME` diisi nama host yang sama tanpa skema. Setiap alamat butuh sertifikat TLS sendiri. Staging tidak boleh berisi data nyata.

Urutan rilis memakai skrip platform: cadangkan, migrasi dengan peran pemilik, ganti `cms` dan `jobs` ke versi yang sama, periksa kesehatan, catat. Bila gagal **tanpa** migrasi, skrip kembali ke versi sebelumnya. Bila migrasi sudah berjalan, skrip berhenti dan manusia memutuskan. Karena itu migrasi SSK harus menambah saja: kolom dihapus satu rilis setelah tidak dipakai.

**Jam cadangan perlu diubah.** Jadwal bawaan pukul 02.00 UTC, yaitu 09.00 WIB, jam kantor. Usulan: 18.00 UTC (01.00 WIB), diikuti salinan luar 18.15 dan latihan pemulihan mingguan. Jadwal pekerja platform juga tidak menetapkan zona waktu, sehingga mengikuti zona waktu server dan harus ditetapkan saat pemasangan.

## 9. Pengamatan

Setiap permintaan membawa correlation ID ke log dan audit. Sejak S1/25 (isu #202) metrik S1 di bawah ini ada, kecuali yang dijelaskan di bawah tabel. Pembacanya `bun run ssk:metrics:check` (pekerjaan terjadwal, hanya-baca, berjalan sebagai `awcms_worker`); angka dan peringatannya dihitung oleh `domain/ssk-metrics.ts`, dan langkah operator ada di [penerapan.md](penerapan.md) bagian 15.

| Metrik | Peringatan bila | Artinya |
| --- | --- | --- |
| Umur langkah `open` terlama | melewati batas tunggu, bawaan 2 hari kerja (OD-07) | Antrean tidak dibuka |
| Umur `scan_status` pending terlama, tanpa berkas surat yang dicabut | 15 menit | Pemindai atau pekerja mati |
| Umur outbox terlama | 10 menit | Pekerja mati |
| Penolakan `MEMBER_CONFLICT` per minggu | tidak ada peringatan | Manfaat REQ-010 |
| Penolakan `ACCESS_DENIED` per pengguna | 20 dalam 10 menit | Coba-coba akses |
| Selisih buku nomor dan dokumen | lebih dari 0 | Cacat serius |
| Umur antrean SRIKANDI terlama (E2) | 7 hari | Naskah belum diarsipkan |
| Tanda tangan `unknown` (E2) | lebih dari 0 selama 1 jam | Layanan bermasalah |
| p95 waktu jawab baca | NFR-01 | Perlu dilihat |
| Umur cadangan berhasil terakhir | 26 jam | RPO terancam |

Metrik tidak memuat nama, NIP, atau ID pegawai.

**Keadaan nyata tiap baris pada S1/25:**

- **Umur langkah `open` terlama**, **umur `scan_status` pending terlama**, **umur outbox terlama**, **`MEMBER_CONFLICT` per minggu**, **`ACCESS_DENIED` per pengguna**, dan **selisih buku nomor dan dokumen** dibaca oleh `ssk:metrics:check` setiap 5 menit. Hasilnya angka bulat (hitungan dan umur dalam detik) di `itemCounts` pekerjaan, yang oleh pelari pekerjaan platform menjadi gauge `job_run_item_count{jobName="ssk:metrics:check"}`; setiap peringatan menjadi satu baris log `warning` berisi id sinyal, bacaan, dan batasnya, dan pekerjaan berakhir `partial` dengan kode keluar bukan nol. Batas tunggu langkah dibaca dari `max_wait_work_days` langkah alurnya, bawaan 2 hari kerja (OD-07), tanpa kalender libur, sama dengan antrean persetujuan. Peringatan `ACCESS_DENIED` terjadi pada 20 penolakan baca atau lebih oleh satu pengguna dalam 10 menit; penghitungan per pengguna selesai di dalam kueri sehingga hanya angka tertinggi dan jumlah pengguna yang mencapai batas yang keluar. Selisih buku nomor adalah nomor tanpa dokumen, ditambah dokumen dan nomor yang tidak sepakat soal pencabutan (pagar basis data mencegah keduanya; sinyal ini menangkap apa yang lolos dari pagar).
- **Umur cadangan berhasil terakhir** dibaca `ops/ssk-backup-age-check.sh` di host, dari waktu ubah penanda yang hanya diperbarui `ops/backup-awcms.sh` setelah cadangan lolos pemeriksaan. Ia tidak menyatakan salinan sampai ke luar host dan tidak menyatakan restore pernah dicoba.
- **p95 waktu jawab baca** adalah kuantil histogram `http_request_duration_ms` milik platform, dihitung penggores (scraper), bukan satu kali jalan pekerjaan; kueri PromQL-nya ada di [penerapan.md](penerapan.md) bagian 15 dan batasnya (NFR-01, 500 ms) ditetapkan pemilik di blueprint.md.
- **Antrean SRIKANDI dan tanda tangan `unknown`** milik E2 dan belum ada.
- **Tidak ada saluran peringatan dan penerima yang disetel.** Kode hanya mencatat log, mengembalikan kode keluar, dan memanggil pustaka pemberitahuan milik operator bila `AWCMS_NOTIFY_LIB` menunjuk satu (hanya skrip cadangan dan pemeriksaan sintetik). Memilih saluran dan penerimanya adalah keputusan pemilik: (ditetapkan pemilik; belum ditetapkan).

## 10. Celah platform yang harus ditutup

Ditemukan dengan memeriksa kode platform, bukan dokumennya. Empat baris terakhir hanya menyangkut slice E1 dan E2.

| Celah | Akibat bila dibiarkan | Ditutup di |
| --- | --- | --- |
| Tidak ada pemindai berkas | THR-011 tidak termitigasi | S1/21 dan adaptor `clamd` (ADR-SSK-0008); terbuka sampai daemonnya dipasang di server |
| `media_library` hanya menerima gambar | Pindaian PDF tidak tersimpan | S1/20 |
| Tidak ada notifikasi dalam aplikasi | Pejabat tidak tahu ada tugas | Penanda tugas dari kueri, §4.5 |
| `/api/v1/health` tidak memeriksa database | Server tampak sehat saat database mati | S1/25, bersama `/api/v1/database/pool/health`. **Bukan perubahan kode**: `/api/v1/health` memang liveness (restart tidak memperbaiki database) dan tetap begitu; kesiapan dibaca `/api/v1/database/pool/health` (`databaseReachable`, `circuitBreakerState`) oleh `ops/synthetic-check.sh` yang sudah ada. Yang tersisa adalah menjadwalkannya di server (penerapan.md bagian 15) |
| Metrik dikumpulkan tetapi bawaannya tidak dikirim ke mana pun | Tidak ada peringatan | S1/25: sinyal S1 kini ada sebagai baris log, kode keluar, dan gauge `job_run_item_count`. **Belum terkirim ke mana pun**: adaptor metrik dan rute pengambilannya adalah keputusan penerapan yang dibiarkan hulu kepada tiap penerapan, dan saluran peringatan adalah keputusan pemilik |
| Batas memori kontainer tidak ditetapkan | Satu kontainer dapat menghabiskan server | S1/26: langkah mengukur dan memasangnya ada di [runbook-operasi.md](runbook-operasi.md) bagian 9; **nilainya (ditetapkan pemilik; belum ditetapkan)** dan belum dipasang |
| Jam cadangan jatuh di jam kantor | Server melambat pukul 09.00 WIB | S1/26: usulan 18.00 UTC dan langkahnya ada di [runbook-operasi.md](runbook-operasi.md) bagian 7; belum diputuskan pemilik dan belum dijadwalkan |
| Undangan akun mensyaratkan e-mail | Ketua RT tanpa e-mail tidak dapat masuk | OD-13, lalu E1/04 |
| Setelah masuk, semua akun tiba di kerangka admin | Mitra melihat menu yang bukan untuknya | E1/05 |
| Tidak ada pembuat PDF di server | ST tidak dapat ditandatangani elektronik | E2/04, ADR-SSK-0013 |
| Tidak ada adaptor tanda tangan elektronik | Sama | E2/06, ADR-SSK-0011 |

## 11. Pilihan yang ditolak

| Pilihan | Mengapa tidak |
| --- | --- |
| Layanan mikro untuk agenda, ST, dan dokumen | Nomor dan persetujuan perlu satu transaksi; bebannya kecil |
| Redis atau broker pesan | Outbox PostgreSQL sudah cukup dan ikut tercadangkan |
| Isolasi `SERIALIZABLE` | Pengguna akan melihat galat coba lagi; kunci eksplisit lebih mudah diuji |
| Unggah langsung dari peramban ke penyimpanan | Lebih cepat, tetapi batas ukuran, tipe, dan sidik jari tidak lagi diperiksa server |
| Cache daftar ST | Data usang di layar persetujuan lebih merugikan daripada 100 milidetik |
| Replika baca | Tidak dibutuhkan sampai beban jauh di atas asumsi |

## 12. Yang membuat rancangan ini berubah

- **OD-01.** Bila semua lembaga memakai SRIKANDI, pencacah SSK hanya dipakai untuk SPD. Jalurnya sudah dirancang di §4.7.
- **OD-12.** Bila pengguna nyata jauh di atas 200, §6 dihitung ulang dari pengukuran.
- **OD-17.** Bila naskah elektronik hanya boleh dibuat di SRIKANDI, jalur TTE dan pembuat PDF tidak dibangun. Jalur SRIKANDI tidak terpengaruh.

## Changelog

### 2026-12-25 - v0.1.15

- Bagian 5: permintaan tentang satu ST, satu langkah, atau antrean hanya membawa ID ST yang dituju. Bagian 6: yang terukur pada lima tahun data, dan yang tersisa bagi seorang pejabat sesudahnya (NFR-01, #308).

### 2026-12-25 - v0.1.14

- Bagian 5: transaksi SSK mematikan kompilasi JIT untuk dirinya sendiri. Bagian 6: yang terukur pada satu tahun data, dan yang membatasi sesudah beberapa tahun (NFR-01, #307, #308).

### 2026-12-24 - v0.1.13

- Lapis API: pada agenda, peran `pejabat` juga menjangkau unit yang sedang ia pimpin (OD-31, #292).

### 2026-12-24 - v0.1.12

- Bagian 9: umur pindaian yang menunggu tidak menghitung berkas surat yang dicabut, karena pemindai tidak menilainya lagi (REQ-027, #290).

### 2026-12-24 - v0.1.11

- Bagian 4.4: pemindai mengubah status ST bersama dokumen ST-nya, dalam transaksi yang sama (REQ-027, #288).

### 2026-12-24 - v0.1.10

- Bagian 4.5: penanda tugas di Beranda mencakup semua pekerjaan S1 yang menunggu pembacanya, bukan hanya langkah persetujuan (REQ-082, #283).

### 2026-12-22 - v0.1.9

- Bagian 1, 4.4, dan 7: bucket privat (ADR-SSK-0015), dan urutan unggah digambar menurut kode: penyimpanan dipanggil di antara dua transaksi. Pembersih harian untuk berkas tanpa catatan yang ditulis sebelumnya tidak pernah ada; kalimatnya dikoreksi.

### 2026-12-22 - v0.1.8

- Bagian 1, 4.4, 7, dan 10: pemindai `clamd` (ADR-SSK-0008) digambar menurut kode: tanpa jawaban pasti berkas tetap `pending`, dan berkas yang ditolak tidak dihapus dari penyimpanan.

### 2026-12-22 - v0.1.7

- Bagian 1: ekspor keluar (`jobs-dedicated`, peran `awcms_ssk_export`) masuk diagram dan daftar komponen (ADR-SSK-0016).

### 2026-12-18 - v0.1.5

- Bagian 10: dua celah S1/26 (batas memori, jam cadangan) menunjuk ke runbook operasi; keduanya masih menunggu keputusan pemilik.

### 2026-12-18 - v0.1.4

- Bagian 9 dan 10: metrik S1 dan peringatannya dibangun (S1/25): `ssk:metrics:check`, `ssk-backup-age-check.sh`, keadaan nyata tiap baris; celah `/api/v1/health` dicatat sebagai bukan perubahan kode; saluran peringatan tetap keputusan pemilik.

### 2026-12-18 - v0.1.3

- Bagian 3: kerangka modul `ssk`, izin, dan dua lapis otorisasi dibangun (S1/01, ADR-SSK-0014).
### 2026-12-17 - v0.1.2

- Pemantauan: batas tunggu bawaan 2 hari kerja (OD-07).

### 2026-12-17 - v0.1.1

- Bagian 8: kolom alamat per lingkungan (instruksi pemilik, 17 Desember 2026) dan paragraf pemasangan. DNS dan deploy belum ada.

### 2026-12-15 - v0.1.0

- Versi awal, disusun setelah memeriksa kode platform.
