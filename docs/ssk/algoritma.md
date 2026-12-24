# Algoritma domain

## Metadata

- Version: `v0.3.14`
- Last updated: `2026-12-24`
- Changeset: `ALG-004: pemeriksaan buku nomor saat transaksi penerbitan ditutup (REQ-026, #299). Sebelumnya: ALG-007 butir 8 baru: unit yang dapat dipilih untuk agenda atau ST baru. ALG-001: unitActive pada jawaban agenda (REQ-001, REQ-005, REQ-006, #296). Sebelumnya: ALG-001: yang disebut jawaban agenda tentang pembacanya (REQ-002, REQ-005, #294). Sebelumnya: ALG-007 butir 7 baru: unit yang dipimpin menurut register pejabat (REQ-003, OD-31, #292). Sebelumnya: ALG-002 butir 6 dan garis waktu: kapan dan oleh siapa ST menjadi ditandatangani (REQ-027, #288). Sebelumnya: ALG-002: isi garis waktu ST. ALG-003: nama pejabat yang disebut garis waktu (REQ-013, #287). Sebelumnya: ALG-013 baru: teks isian, bentuk baku, dan karakter yang ditolak (REQ-081, #276). Sebelumnya: ALG-009 butir 1 dan 13: logo daerah dan logo UPTD pada kop surat (REQ-080, #251). Sebelumnya: ALG-006: sumber dana dan kode rekening harus aktif di daftar bersama saat disimpan dan saat diajukan (REQ-079, #260). ALG-009 butir 10: yang dicetak kodenya. Sebelumnya: ALG-007 butir 6: unit pegawai adalah unit pada masa kerja yang mencakup hari ini (REQ-033, #254). Sebelumnya: ALG-009 butir 12: jabatan mana yang dicetak (REQ-078, #249). Sebelumnya: ALG-009: isi ST, sepuluh baris formulir SPD, delapan bagian halaman belakang, akun tanpa jumlah uang, dan isian yang dicetak titik-titik (#250). Sebelumnya: ALG-003: penyetuju kepala UPTD yang bertugas tidak lagi berlabel usulan (OD-06). Sebelumnya: ALG-003 dan ALG-002: bagaimana keputusan dijalankan di kode (S1/16): wewenang dibaca ulang, kapasitas tercatat, urutan kunci, dan ST keluar dari peninjauan hanya lewat keputusan. Sebelumnya: ALG-012: foto tamu wajib (butir 3), tidak dikoreksi (butir 11), dan kolom foto pada tabel siapa melihat apa (butir 12); butir 13 penghapusan foto lebih dulu. Sebelumnya: ALG-012 buku tamu, QR, dan kata sandi titik.`

Spesifikasi lengkap (status, syarat, invarian) wajib di sini karena slice S1 menyangkut uang, perubahan status, dan konkurensi. Kode galat mengikuti `kontrak/openapi.yaml`.

### ALG-001 Status agenda

| Dari                       | Peristiwa  | Syarat                                                                                    | Ke        |
| -------------------------- | ---------- | ----------------------------------------------------------------------------------------- | --------- |
| -                          | buat       | pembuat anggota unit, unit aktif (ALG-007 butir 8)                                        | draft     |
| draft                      | ajukan     | isian wajib lengkap                                                                       | proposed  |
| proposed                   | konfirmasi | pejabat unit yang berlaku, jabatan apa pun (usulan OD-32), bukan pembuat                  | confirmed |
| proposed                   | kembalikan | pejabat unit, alasan diisi                                                                | draft     |
| draft, proposed, confirmed | batalkan   | tidak ada ST aktif, alasan diisi                                                          | cancelled |
| confirmed                  | selesai    | waktu selesai sudah lewat                                                                 | completed |

**Invarian:** agenda `cancelled` dan `completed` tidak berubah lagi. ST hanya dapat dibuat dari `confirmed`. ST aktif berarti status selain `rejected`, `cancelled`, dan `revoked`.

**Yang disebut jawaban tentang pembacanya.** Setiap agenda yang dikirim API memuat tiga isian yang dihitung pada permintaan itu dan tidak bergantung pada statusnya:

- `createdByMe`: pembaca membuatnya.
- `mayDecide`: pembaca memegang jabatan yang berlaku di unit agenda itu, dan `ssk.agendas.approve` menjangkau unit itu.
- `mayCreateDutyOrder`: `ssk.duty_orders.create` menjangkau unit itu.

Isian keempat, `unitActive`, menyebut keadaan unitnya. ST baru untuk unit yang sudah tidak aktif ditolak, siapa pun pembuatnya.

Layar memakainya supaya tidak menawarkan tindakan yang akan ditolak. Yang memutuskan tetap API dan basis data.

### ALG-002 Status Surat Tugas

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> in_review: ajukan
    in_review --> returned: kembalikan
    returned --> in_review: ajukan ulang, putaran + 1
    in_review --> approved: langkah akhir disetujui
    in_review --> rejected: tolak
    draft --> cancelled: batalkan
    in_review --> cancelled: batalkan
    returned --> cancelled: batalkan
    approved --> cancelled: batalkan
    approved --> issued: terbitkan
    issued --> signed: pindaian ST lolos pemindaian
    issued --> revoked: cabut
    signed --> revoked: cabut
```

Diagram menunjukkan bahwa ST yang sudah terbit tidak dapat dibatalkan, hanya dicabut oleh pejabat akhir.

**Invarian**

1. Isi hanya dapat diubah pada `draft` dan `returned`.
2. Setiap pengajuan membuat tepat satu putaran dengan SHA-256 dari JSON kanonis isinya.
3. ST tidak dapat mencapai `approved` tanpa keputusan setuju pada langkah `is_final` di putaran berjalan.
4. ST tidak dapat mencapai `issued` tanpa nomor.
5. Mencabut dokumen ST mencabut semua SPD-nya dalam transaksi yang sama.
6. ST mencapai `signed` bersama dokumen ST-nya, dalam transaksi yang mencatat pindaiannya bersih. Yang menulisnya hanya pemindai, bukan permintaan pengguna. Pindaian SPD tidak mengubah status ST.

**Sidik jari:** kunci JSON diurutkan, angka uang berupa string, tanpa spasi, UTF-8 NFC. Uji memakai vektor tetap supaya dua implementasi tidak menyimpang.

**Transaksi:** baris ST dikunci `FOR UPDATE`, versi dibandingkan, lalu putaran, langkah, peristiwa, dan audit ditulis bersama. Salah satu gagal berarti semua batal. Urutan kunci sesudah ST terbit: ST, dokumennya, lalu berkas pindaiannya. Pencabutan mengunci ST dan dokumennya, unggahan mengunci dokumen dan berkasnya, dan pemindaian mengunci ketiganya selama ST masih `issued`; tidak ada yang mengunci dengan urutan sebaliknya. Pemindai yang menemukan ST sudah dicabut atau berkasnya sudah diganti tidak menulis apa pun.

**Garis waktu (REQ-013):** satu baris per perubahan status, dengan waktu, jabatan pelakunya, dan alasannya. Penerbitan satu baris, berapa pun SPD-nya. Penandatanganan memakai waktu pindaian ST pertama kali dinyatakan bersih; pindaian pengganti tidak menambah baris. Pembatalan dan pencabutan selalu baris terakhir, juga bila waktunya sama dengan atau sedikit lebih awal daripada baris sebelumnya karena transaksinya menunggu. Mencabut ST tercatat beserta alasannya; mencabut satu SPD tidak mengubah status ST, jadi tidak ada di garis waktunya.

### ALG-003 Menyusun dan menjalankan langkah

Masukan: kebijakan terbit untuk tingkat organisasi dengan `effective_from` terbesar yang tidak melewati hari ini, unit pembuat, dan ada tidaknya biaya.

1. Salin langkah kebijakan menjadi langkah putaran, sesuai urutan.
2. Tentukan unit tiap langkah: `own_unit`, `parent_unit`, atau `institution`.
3. Langkah `has_cost` pada ST tanpa biaya menjadi `skipped` dengan alasan `no_cost`. Langkah `from_subunit` menjadi `skipped` dengan alasan `not_subunit` bila unit pembuat adalah unit puncak lembaganya.
4. Untuk setiap langkah lain, cari pejabat yang berlaku. Plt dan Plh mendahului definitif. Bila pejabat langkah `unit_head` juga pejabat langkah berikutnya yang akan berjalan, langkah `unit_head` menjadi `skipped` dengan alasan `same_officer`: ia tetap memutuskan, satu kali, di langkah yang lebih tinggi. Aturan ini **tidak** berlaku untuk langkah keuangan.
5. Keluarkan pembuat dan semua pelaksana. Bila tidak ada yang tersisa, tolak dengan `NO_ELIGIBLE_APPROVER`.
6. Buka langkah pertama yang tidak dilewati.

Pada setiap keputusan, pemegang jabatan diperiksa **lagi**, karena pejabat dapat berganti di antara pengajuan dan keputusan.

**Nama pejabat di garis waktu.** Langkah yang sudah diputuskan menyebut yang memutuskannya. Langkah yang terbuka atau menunggu menyebut pemegang jabatannya hari ini menurut aturan yang sama dengan keputusannya: masa jabatan yang berlaku, Plt dan Plh lebih dulu, bukan pembuat, bukan pelaksana, dan belum memutuskan langkah lain di putaran itu. Bila tidak ada, namanya kosong dan layar meminta administrator menunjuk pengganti. Langkah yang ditutup tetap menyebut pejabat yang direncanakan saat pengajuan.

**Menjalankan keputusan (S1/16).** Satu transaksi mengunci baris ST lalu baris langkah (urutan yang sama dengan pembatalan, supaya tidak saling menunggu), membaca ulang pemegang jabatan yang berlaku untuk jabatan dan unit langkah itu (Plt dan Plh didahulukan bila orangnya memegang lebih dari satu baris), menulis keputusan dengan baris pejabat itu sebagai bukti kapasitas, memindahkan langkah, lalu membuka langkah berikutnya yang masih menunggu atau, bila tidak ada, menyetujui ST. Pengembalian dan penolakan mengakhiri peninjauan dan menutup langkah yang tersisa. Keputusan yang menyebut sidik jari selain milik putaran berjalan ditolak sebagai `STALE_ROUND`, begitu pula langkah yang tidak lagi terbuka; langkah yang sudah diputuskan dijawab `ALREADY_DECIDED`. Pengajuan ulang menyusun putaran baru dari langkah 1; keputusan putaran lama tetap terbaca di garis waktu.

| Kasus                          | Biaya | Pelaksana                                    | Hasil                                                                                          |
| ------------------------------ | ----- | -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Dinas, biasa                   | ya    | staf                                         | kepala bidang, sekretaris, keuangan, kepala dinas                                              |
| Dinas, tanpa biaya             | tidak | staf                                         | kepala bidang, sekretaris, keuangan dilewati, kepala dinas                                     |
| Kepala bidang bertugas         | ya    | kepala bidang                                | langkah 1 butuh Plh; tanpa Plh pengajuan ditolak                                               |
| Puskesmas                      | ya    | staf                                         | pimpinan subunit dilewati, kepala TU, keuangan, kepala puskesmas                               |
| Tata usaha puskesmas           | tidak | staf                                         | pimpinan subunit dilewati karena orangnya sama, kepala TU, keuangan dilewati, kepala puskesmas |
| Pustu atau poskesdes           | tidak | staf                                         | penanggung jawab pustu, kepala TU, keuangan dilewati, kepala puskesmas                         |
| Seksi rumah sakit              | ya    | staf                                         | kepala seksi, kepala subbagian TU, direktur                                                    |
| UPTD farmasi atau laboratorium | ya    | staf                                         | kepala subbagian TU, kepala UPTD                                                               |
| Kepala UPTD bertugas           | ya    | kepala puskesmas, direktur, atau kepala UPTD | kepala dinas, atasan langsungnya (OD-06, diputuskan)                                           |

Susunan langkah di tabel adalah data awal usulan, bukan aturan kode (OD-02). Bentuk lengkapnya ada di [katalog organisasi](katalog/organisasi.md).

Di rumah sakit, kepala subbagian TU sekaligus pejabat keuangan. Ia karena itu hanya muncul **sekali** dan selalu memutuskan. Dua langkah untuk orang yang sama akan selalu tertahan SOD-03.

**Invarian:** paling banyak satu langkah `open` per putaran; satu keputusan per langkah; satu orang paling banyak satu keputusan per putaran. Dua keputusan bersamaan diselesaikan kunci baris langkah: yang kedua mendapat 409.

### ALG-004 Nomor surat

Dalam transaksi penerbitan:

1. Pastikan ST `approved`, templat terbit tersedia, dan untuk ST berbiaya pejabat penerbit SPD terdaftar (ALG-009).
2. Kunci baris pencacah `(unit, jenis, tahun)`; buat bila belum ada.
3. Naikkan `last_value`, susun nomor menurut pola, dan catat di buku nomor.
4. Untuk SPD, ulangi per pelaksana menurut `sort_no`.
5. Bekukan cuplikan, hitung sidik jari, dan simpan dokumen.

Bila transaksi gagal, pencacah ikut batal sehingga tidak ada nomor yang hilang. Saat transaksi ditutup, basis data memeriksa setiap deret yang pencacahnya diubah transaksi itu: pencacahnya harus sama dengan nomor tertinggi deret itu di buku nomor. Yang dibandingkan adalah pencacah pada akhir transaksi, karena satu penerbitan mengambil satu nomor SPD untuk setiap pelaksana dari deret yang sama. Pencabutan mengubah status nomor menjadi `void` dan tidak menurunkan pencacah. Tahun mengikuti tanggal WIB saat terbit.

Perbup 7/2025 Pasal 22 menyerahkan penomoran ke aturan lain, sehingga pola resmi belum diketahui (OD-03). Contoh di dokumen dan prototipe berawalan `CONTOH/` supaya tidak disangka nomor sah.

### ALG-005 Bentrok penugasan

Dua rentang tanggal tertutup bentrok bila `a.mulai <= b.selesai` dan `b.mulai <= a.selesai`, untuk pegawai yang sama dan dua ST yang berbeda. Yang dihitung hanya ST yang sudah pernah diajukan dan belum ditolak, dibatalkan, atau dicabut. Draf yang belum diajukan tidak memblokir siapa pun.

| ST pertama | ST kedua | Akibat                   |
| ---------- | -------- | ------------------------ |
| berbiaya   | berbiaya | tolak, `MEMBER_CONFLICT` |
| berbiaya   | tidak    | peringatan di tinjauan   |
| tidak      | berbiaya | peringatan di tinjauan   |
| tidak      | tidak    | peringatan di tinjauan   |

Tanggal yang bersentuhan dihitung bentrok: ST tanggal 12 sampai 14 bentrok dengan ST yang mulai tanggal 14. Kebijakan daerah mungkin membolehkan rangkaian seperti itu (OD-08).

**Konkurensi:** pengajuan mengambil kunci advisori per pegawai secara berurutan menurut ID sebelum memeriksa, sehingga dua ST yang diajukan bersamaan tidak sama-sama lolos.

### ALG-006 Biaya

- `jumlah = round(volume x harga satuan, 2)`, dihitung kolom `GENERATED` di database.
- Total adalah penjumlahan jumlah baris. Tidak ada pembulatan kedua.
- Nilai yang tidak sesuai pola `^\d{1,12}\.\d{2}$` ditolak. Angka pecahan biner tidak pernah dipakai.
- `has_cost` benar bila ada baris dengan jumlah lebih dari nol.
- Sumber dana dan kode rekening sebuah baris harus sama persis dengan kode butir yang aktif di daftar bersama (REQ-079). Itu diperiksa saat baris disimpan dan sekali lagi saat ST diajukan, karena butir dapat dinonaktifkan di antaranya. Baris menyimpan salinan kodenya, jadi menonaktifkan butir tidak mengubah ST yang sudah diajukan.

| Volume | Harga satuan | Jumlah    |
| ------ | ------------ | --------- |
| 3.00   | 100000.00    | 300000.00 |
| 1.00   | 250000.00    | 250000.00 |
| 0.33   | 100.01       | 33.00     |

Baris ketiga memastikan pembulatan: 33,0033 menjadi 33,00.

### ALG-007 Hierarki unit dan wilayah kerja

1. Jenis induk harus termasuk daftar `parents` untuk jenis unit itu di [katalog organisasi](katalog/organisasi.md). Selain itu `PARENT_NOT_ALLOWED`.
2. `org_level` dan lembaga puncak diturunkan dari hierarki, bukan diisi pengguna. Lembaga puncak adalah leluhur terdekat dengan `is_institution`, termasuk unit itu sendiri.
3. Unit yang sudah memiliki ST tidak dapat dipindah ke lembaga lain. Nonaktifkan, lalu daftarkan unit baru.
4. Satu desa atau kelurahan hanya milik satu puskesmas (`AREA_TAKEN`).
5. Wilayah pustu dan poskesdes harus bagian dari wilayah puskesmas induknya (`OUTSIDE_PARENT_AREA`). Menghapus desa dari puskesmas ditolak selama pustu di bawahnya masih memakainya.
6. **Unit seorang pegawai** dibaca dari data kepegawaian: kantor pada masa kerja yang mencakup hari ini menurut WIB, yaitu yang sudah mulai dan belum berakhir. Mutasi dan akhir masa kerja boleh dicatat lebih awal; keduanya berlaku pada harinya tanpa tindakan siapa pun. Dari unit ini dihitung cakupan akses, pemilih pegawai, pelaksana ST, isian jabatan, dan isi surat. Pegawai yang masa kerjanya belum mulai atau sudah berakhir tidak punya unit dan tidak dapat menjadi pelaksana ST baru. Bila seseorang mulai bekerja lagi sebelum masa kerja lamanya berakhir, unitnya adalah yang baru; bila kantor barunya bukan unit SSK, yang lama sampai berakhir. Itu menentukan cakupan aksesnya, dan nomor pegawai serta pangkatnya sebagai penanda tangan.
7. **Unit yang dipimpin seseorang** dibaca dari register pejabat, bukan dari data kepegawaian: unit tempat ia memegang jabatan `unit_head`, atau `final_approver` bila unit itu lembaga puncak, dengan kapasitas definitif, Plt, atau Plh, dan dengan masa jabatan yang mencakup saat permintaan diterima dan belum diakhiri. Unit itu menambah cakupan peran `pejabat` untuk membaca, mengonfirmasi, mengembalikan, dan membatalkan agenda, dan hanya untuk itu (OD-31). Unit di bawahnya tidak ikut, jabatan lain di register tidak membukanya, dan membuat agenda atau ST tetap mengikuti unit tempat ia bekerja (butir 6).
8. **Unit yang dapat dipilih** untuk agenda atau ST baru adalah unit aktif yang dijangkau izin membuatnya (`ssk.agendas.create` atau `ssk.duty_orders.create`): unit tempat pembuatnya bekerja (butir 6) dan unit di bawahnya dalam lembaga yang sama. Server yang menghitung daftarnya, dan formulir menampilkannya apa adanya. Unit yang sudah tersimpan di sebuah draf agenda boleh dipertahankan, juga sesudah pembuatnya pindah atau unit itu tidak aktif lagi.

| Unit      | Induk             | Hasil                       |
| --------- | ----------------- | --------------------------- |
| Pustu     | puskesmas         | diterima, tingkat puskesmas |
| Pustu     | UPTD laboratorium | ditolak                     |
| Puskesmas | dinas             | diterima                    |
| Puskesmas | puskesmas lain    | ditolak                     |

Desa tanpa puskesmas bukan galat, tetapi ditampilkan sebagai daftar yang perlu dilengkapi.

### ALG-008 Siapa melihat jadwal yang dibagikan

Setiap wilayah punya **jalur**: `62.01.01.2005.RW001.RT002` berarti RT 002 di RW 001, satu desa, satu kecamatan, satu kabupaten, satu provinsi. Jalur nasional kosong.

Sebuah jadwal tampil bagi satu akun bila **semua** syarat terpenuhi:

1. Akses mitra berlaku hari ini: sudah mulai, belum berakhir, tidak dicabut.
2. Jenjangnya berhak atas jadwal. Pusat dan provinsi hanya berhak atas rekap.
3. Ada target yang jalurnya sama dengan jalur akun, di atasnya, atau di bawahnya. Perbandingan dilakukan per ruas, sehingga `RT01` tidak cocok dengan `RT010`.
4. Jadwal `published`, atau `withdrawn` dan tanggal kegiatannya belum lewat.

| Dibagikan ke      | RT 02 (RW 01) | RT 04 (RW 02) | RW 01 | Desa itu | Desa lain | Kecamatan | Provinsi |
| ----------------- | ------------- | ------------- | ----- | -------- | --------- | --------- | -------- |
| Seluruh desa      | ya            | ya            | ya    | ya       | tidak     | ya        | rekap    |
| RT 02 saja        | ya            | tidak         | ya    | ya       | tidak     | ya        | rekap    |
| Seluruh kecamatan | ya            | ya            | ya    | ya       | ya        | ya        | rekap    |

Aturan tambahan:

- Penerima hanya melihat nama wilayah tujuan yang juga memenuhi syarat 3. Ketua RT 02 tidak diberi tahu bahwa RT 05 ikut menerima.
- Jadwal di luar hak dijawab 404, sama dengan jadwal yang tidak ada.
- Rekap menghitung jadwal `published` per unit, dan per wilayah satu tingkat di bawah pembacanya: kecamatan untuk pusat, provinsi, dan kabupaten; desa untuk kecamatan. Judul dan tempat tidak ikut.
- Puskesmas hanya dapat membagikan ke wilayah kerjanya. Dinas dan UPTD lain dapat membagikan ke seluruh kabupaten.
- Agenda yang dibatalkan menarik jadwalnya dalam transaksi yang sama.

### ALG-009 Bentuk cetak dan penanda tangan

1. **Kop** berasal dari lembaga puncak unit pembuat, bukan dari bidang atau pustu. Dinas: nama pemerintah kabupaten, lalu nama dinas yang ditebalkan. UPTD: nama pemerintah kabupaten, nama dinas, lalu nama UPTD yang ditebalkan. Perbandingan ukuran hurufnya 3 banding 4. Logonya menurut butir 13.
2. **ST** ditandatangani pemegang langkah akhir. Sebutannya jabatan dan lembaganya, misalnya "Kepala Dinas Kesehatan Contoh". Pejabat sementara didahului "Plt." atau "Plh." di depan jabatan yang digantikan, **bukan** di depan jabatan aslinya.
3. **SPD** ditandatangani pemegang jabatan `commitment_officer` di lembaga itu. Bila kosong, seluruh penerbitan ditolak dengan `NO_SPD_ISSUER` sebelum nomor diambil. Sebutannya berasal dari templat.
4. **Blok tanda tangan** memuat nama, pangkat dan golongan, serta NIP. Pada SPD pangkat tidak dicetak, mengikuti contoh lampirannya.
5. **Paraf hierarki** berisi jabatan yang menyetujui di bawah penanda tangan, dari yang tertinggi, paling banyak tiga. Langkah yang dilewati tidak dicetak. Letaknya di lembar terakhir ST dan lembar pertama SPD.
6. **Halaman belakang SPD** (blok `itinerary`) mencetak nama tempat berurutan pada bagian I sampai VI: kedudukan, setiap tujuan, lalu kembali ke kedudukan. Tanggal, nama, dan NIP pejabat setempat dibiarkan kosong karena merekalah yang mengesahkannya. Bagian VII catatan lain-lain, VIII PERHATIAN, lalu tanda tangan penerbit.
7. Rincian biaya **tidak** dicetak pada SPD, karena formulirnya tidak memuatnya. Yang tercetak hanya akun yang dibebani (butir 10).
8. **Isi ST** (blok `duty_form`) berurutan: judul dan nomor, Dasar, MEMERINTAHKAN, Kepada, Untuk. Dasar memakai dasar yang ditulis pembuat; bila kosong, judul dan tanggal agendanya. Untuk memuat tiga butir: judul dan uraian tugas, tempat, lalu waktu beserta jumlah harinya.
9. **Formulir SPD** (blok `travel_form`) memuat "Lembar ke", "Kode No.", dan nomor, lalu sepuluh baris menurut tabel di bawah. Isinya dari putaran yang disetujui, bukan dari ST yang sedang berjalan.
10. **Akun** pada baris 9 adalah kode rekening pada baris biaya pelaksana itu dan baris biaya bersama. Baris tanpa kode rekening memakai sumber dananya. Yang dicetak kodenya, bukan keterangannya. Kode itu disalin tanpa jumlah uang ke bagian `identities` saat ST diajukan, karena operator surat tidak dapat membaca bagian biaya (REQ-034).
11. **Isian tanpa sumber data** dicetak sebagai titik-titik untuk diisi tangan dan tidak ditebak: "Lembar ke", "Kode No.", tempat penetapan, akun yang tidak tercatat, serta pangkat dan tingkat biaya pelaksana yang jabatannya belum tercatat. Hal yang sama berlaku untuk pangkat penanda tangan ST. Pangkat pegawai yang jabatannya tercatat tanpa pangkat (non-ASN) dicetak "-"; pada tanda tangan barisnya tidak ada.
12. **Jabatan yang dicetak** adalah isian yang tidak dibatalkan, mencakup hari ini menurut WIB, dan dicatat untuk unit tempat pegawai itu bekerja sekarang (REQ-078). Bagi pelaksana dibaca saat ST diajukan, bagi penanda tangan saat surat terbit. Isian dari unit lama tidak dipakai; sampai unit barunya mencatat, pegawai itu diperlakukan seperti belum tercatat dan nama jabatannya diambil dari data kepegawaian. Bila ia kembali ke unit lamanya, isian unit itu yang masih terbuka berlaku lagi. Unit "sekarang" ditetapkan ALG-007 butir 6.
13. **Logo pada kop** (REQ-080): logo daerah di kiri dan, bila lembaga pada butir 1 bukan dinas, logo lembaga itu di kanan. Yang tercetak adalah logo yang berlaku saat surat terbit. Cuplikan surat menyimpan id, sidik jari, dan teks pengganti tiap logo, jadi mengganti atau melepas logo tidak mengubah surat yang sudah terbit. Logo yang belum ada tidak diberi tanda atau tempat kosong bertulisan. Nama lembaga tetap di tengah halaman, walaupun logonya hanya satu. Tiap logo dicetak paling lebar dan paling tinggi 22 mm tanpa mengubah perbandingan sisinya. Ukuran itu usulan prototipe, karena Perbup 7/2025 tidak menyebutnya.

| Baris | Isi | Sumber |
| ----- | --- | ------ |
| 1 | Sebutan penerbit SPD | sebutan dari templat, nama dari register pejabat |
| 2 | Nama/NIP pegawai | pelaksana; NIP penuh |
| 3 | Pangkat dan golongan, jabatan/instansi, tingkat biaya | pelaksana saat ST diajukan (butir 12) |
| 4 | Maksud perjalanan dinas | judul ST |
| 5 | Alat angkut | ST |
| 6 | Tempat berangkat dan tujuan | ST |
| 7 | Lama, tanggal berangkat, tanggal kembali | tanggal ST; lama dihitung termasuk hari pertama dan terakhir |
| 8 | Pengikut | dicetak kosong ([dpia.md](dpia.md)) |
| 9 | Pembebanan anggaran: instansi dan akun | lembaga pembuat ST; akun menurut butir 10 |
| 10 | Keterangan lain-lain | nomor ST |

| Keadaan                            | Kop       | Penanda tangan ST                  | Penanda tangan SPD     |
| ---------------------------------- | --------- | ---------------------------------- | ---------------------- |
| ST bidang, kepala dinas definitif  | Dinas     | Kepala Dinas Kesehatan Contoh      | penerbit SPD dinas     |
| ST bidang, sekretaris menjadi Plh. | Dinas     | Plh. Kepala Dinas Kesehatan Contoh | penerbit SPD dinas     |
| ST pustu                           | Puskesmas | Kepala Puskesmas Contoh 1          | penerbit SPD puskesmas |
| ST seksi rumah sakit               | RSUD      | Direktur RSUD Pratama Contoh       | penerbit SPD RSUD      |

Bagian I sampai VI menampung empat tujuan. Dengan lima tujuan atau lebih, semua tempat dicetak sebagai tabel supaya tidak ada yang hilang; lembar tambahan menurut formulir resmi belum dirancang.

### ALG-010 Jalur naskah dan tanda tangan elektronik

**Jalur.** Saat terbit, jalur yang berlaku bagi lembaga dan jenis naskah dibekukan pada dokumen. Tanpa jalur terbit, yang dipakai `paper`. SPD selalu `paper` (OD-18, keputusan pemilik 17 Desember 2026).

| Jalur      | Nomor diambil saat                       | Dokumen `signed` setelah                                  |
| ---------- | ---------------------------------------- | --------------------------------------------------------- |
| `paper`    | terbit                                   | pindaian lolos pemeriksaan                                |
| `ssk_sign` | terbit, karena nomor harus ada di berkas | TTE diverifikasi                                          |
| `srikandi` | nomor SRIKANDI dicatat operator          | nomor dicatat, karena naskah sudah ditandatangani di sana |

**Permintaan tanda tangan.**

| Dari                             | Peristiwa                        | Syarat                                    | Ke        |
| -------------------------------- | -------------------------------- | ----------------------------------------- | --------- |
| -                                | PDF dibuat                       | dokumen terbit di jalur `ssk_sign`        | ready     |
| ready                            | minta OTP                        | penanda tangan hari ini; sertifikat ISSUE | otp_sent  |
| otp_sent                         | kirim kode                       | sidik jari sama dengan berkas tersimpan   | signing   |
| signing                          | berkas diterima                  | -                                         | verifying |
| verifying                        | utuh, dipercaya, nama cocok      | -                                         | signed    |
| verifying                        | tidak cocok                      | -                                         | failed    |
| signing                          | kode ditolak                     | -                                         | ready     |
| signing                          | tidak ada jawaban dalam 60 detik | -                                         | unknown   |
| unknown, failed                  | coba lagi                        | berkas belum dicabut                      | ready     |
| ready, otp_sent, unknown, failed | alihkan ke kertas                | operator, alasan diisi                    | cancelled |

**Penanda tangan hari ini** adalah pemegang jabatan akhir pada tanggal tanda tangan, Plt atau Plh mendahului definitif. Bila pejabatnya berganti setelah terbit, berkas dibuat ulang dengan nama baru dan nomor yang sama, karena nama tercetak di berkas.

**Invarian:** paling banyak satu permintaan aktif per dokumen; satu berkas bertanda tangan per dokumen; OTP dan passphrase tidak pernah ditulis ke mana pun; dokumen yang sudah `signed` tidak dapat dialihkan ke kertas.

### ALG-011 Antrean SRIKANDI

1. Baris antrean dibuat pada dua keadaan: ST disetujui di jalur `srikandi` (tujuan `issue`), atau TTE selesai di jalur `ssk_sign` (tujuan `file`).
2. Adaptor `manual`: operator mencatat nomor dan tanggal. Nomor yang sudah dipakai naskah lain ditolak dengan `NUMBER_TAKEN`.
3. Pada tujuan `issue`, nomor itu masuk buku nomor dengan penanda asal SRIKANDI. Pencacah ST di SSK tidak bergerak. SPD untuk ST berbiaya terbit di SSK pada saat yang sama, dengan nomor SSK dan tanda tangan basah.
4. Adaptor `api`: pekerja mengirim satu kali dengan `correlation_key` yang tetap. Bila jawaban hilang, keadaannya `unknown`, dan percobaan berikutnya **mencari** dengan kunci itu sebelum mengirim lagi. Bila antarmukanya tidak menyediakan pencarian, baris `unknown` hanya boleh diselesaikan manusia.
5. Percobaan diulang paling banyak tujuh kali dengan jeda yang membesar, lalu menjadi `failed` dan masuk Beranda operator.

| Keadaan                      | Yang dilihat operator                    |
| ---------------------------- | ---------------------------------------- |
| menunggu kurang dari 7 hari  | baris di antrean                         |
| menunggu lebih dari 7 hari   | tugas di Beranda                         |
| ST dicabut sebelum terdaftar | baris dibatalkan                         |
| ST dicabut setelah terdaftar | tugas untuk mencabutnya juga di SRIKANDI |

### ALG-012 Buku tamu, kode QR, dan kata sandi titik

**Titik.** Sebuah titik buku tamu menempel pada satu unit berjenis apa pun di [katalog organisasi](katalog/organisasi.md): dinas, sekretariat, bidang, puskesmas, pustu, poskesdes, rumah sakit, atau UPTD lain. Lembaga titik diturunkan dari unitnya (ALG-007), sehingga admin hanya mengatur titik dalam lembaganya. Satu unit boleh punya beberapa titik, misalnya lobi dan ruang bidang.

**Status kunjungan.**

```mermaid
stateDiagram-v2
    [*] --> on_site: dicatat petugas atau diisi lewat QR
    on_site --> completed: Pulang oleh petugas, atau Saya sudah pulang oleh tamu
    on_site --> departure_unrecorded: jam tutup titik, atau pergantian hari
    on_site --> cancelled: batal dengan alasan
    completed --> cancelled: batal dengan alasan
    departure_unrecorded --> completed: petugas mengisi waktu pulang dengan alasan
```

Diagram menunjukkan bahwa setiap kunjungan berakhir di selesai, pulang tidak tercatat, atau dibatalkan, dan tidak pernah dihapus.

1. **Nomor urut.** `daily_number` diambil dari pencacah per titik per `visit_date` dengan `SELECT ... FOR UPDATE` dalam transaksi penyimpanan. Nomor kunjungan yang dibatalkan tidak dipakai ulang.
2. **Waktu.** Waktu datang dan pulang memakai jam server, bukan jam ponsel tamu. Hari/Tanggal mengikuti zona waktu tenant.
3. **Isian wajib.** Nama tamu, instansi atau asal, nomor HP atau WA, jenis dan uraian keperluan, unit yang dikunjungi, dan yang dituju (pegawai terpilih atau teks). Tanda tangan wajib bila `signature_required`. **Foto tamu selalu wajib**, di saluran petugas (petugas memotret tamu) dan saluran QR (tamu memotret dirinya); tanpa foto, baris kunjungan dan nomor urut tidak dibuat, dan foto disimpan dalam transaksi yang sama dengan kunjungan. Persetujuan pemberitahuan privasi selalu wajib. Jabatan diisi bila ada, karena warga umum tidak selalu memilikinya.
4. **Nomor HP.** Dinormalkan ke bentuk +62. Ditolak bila bukan nomor seluler Indonesia. Di setiap daftar, rekap, pemberitahuan, dan cetakan tanpa izin kontak, nomor disamarkan menjadi empat angka depan, bintang, dan empat angka belakang.
5. **Kode QR.** Isinya alamat `https://<domain>/tamu/<token>`, dengan token acak 128 bit yang hanya disimpan sebagai hash. Ganti QR membuat token baru, menaikkan `qr_version`, dan mengakhiri semua sesi tamu titik itu. Token salah, token lama, dan titik nonaktif dijawab sama (404), kecuali titik yang sah tetapi ditutup, yang menjawab `open: false` agar tamu diarahkan ke petugas.
6. **Pengisian mandiri terbuka** bila semua benar: titik `active`, `self_service_enabled`, dan jam sekarang di antara `self_service_opens_at` dan `self_service_closes_at` bila keduanya diisi.
7. **Kata sandi titik.** Bila `password_enabled`, sesi tamu hanya dibuka setelah kata sandi cocok. Bila dimatikan, sesi dibuka tanpa kata sandi dan hash lama dihapus. Batas percobaan per titik dan per alamat jaringan serta masa sesi (ditetapkan pemilik; belum ditetapkan, OD-23); prototipe memakai lima percobaan sebagai nilai simulasi. Pesan salah tidak menyebut sisa percobaan.
8. **Sesi tamu** adalah cookie `ssk_guest` yang terikat pada titik, `qr_version`, dan masa berlaku singkat. Ia hanya dapat membuat satu kunjungan dan menandai pulang kunjungan itu pada hari yang sama. Ia tidak pernah membaca kunjungan lain atau daftar pegawai.
9. **Yang dituju.** Petugas memilih pegawai dari unit yang dikunjungi atau menulis teks. Tamu hanya menulis teks dan memilih unit; petugas dapat menautkannya ke pegawai sesudahnya lewat koreksi.
10. **Tutup hari.** Pada `self_service_closes_at`, atau pukul 00.00 bila tidak diisi, kunjungan `on_site` menjadi `departure_unrecorded` oleh pekerja terjadwal. Petugas masih dapat mengisi waktu pulang dengan alasan.
11. **Koreksi** menyimpan nama kolom dan nilai lama di `awcms_ssk_guest_visit_events`. Waktu datang, saluran, tanda tangan, dan foto tidak dapat dikoreksi; foto yang salah orang berarti kunjungan dibatalkan dan dicatat ulang.
12. **Siapa melihat apa.**

| Peran               | Daftar kunjungan            | Nomor HP utuh dan tanda tangan | Foto tamu                                                          | Rekap | Cetak atau ekspor                 |
| ------------------- | --------------------------- | ------------------------------ | ------------------------------------------------------------------ | ----- | --------------------------------- |
| Petugas buku tamu   | titik di unitnya            | ya, tercatat di jejak audit    | ya, tercatat di jejak audit                                        | ya    | ya, nomor utuh hanya bila diminta |
| Pegawai yang dituju | hanya yang menyebut dirinya | tidak                          | ya, hanya kunjungan yang menyebut dirinya, tercatat di jejak audit | tidak | tidak                             |
| Pejabat unit        | unitnya                     | tidak                          | tidak                                                              | ya    | tidak                             |
| Admin lembaga       | lembaganya                  | tidak                          | tidak                                                              | ya    | ya, tanpa kontak                  |
| Auditor             | semua                       | ya, tercatat di jejak audit    | ya, tercatat di jejak audit                                        | ya    | tidak                             |
| Tamu lewat QR       | hanya tanda terimanya       | tidak                          | tidak                                                              | tidak | tidak                             |
| Mitra wilayah       | tidak                       | tidak                          | tidak                                                              | tidak | tidak                             |

13. **Foto tamu.** Foto tidak pernah ada di daftar (hanya `has_photo`), rekap, cetakan bawaan, ekspor, atau isi peristiwa. Gambar dihapus lebih dulu daripada nomor HP dan tanda tangan, sesuai masa simpan foto (ditetapkan pemilik; belum ditetapkan, OD-22 dan OD-09): pekerja retensi mengosongkan `storage_key` dan mengisi `deleted_at`, dan baris tetap. Selama masa simpan belum ditetapkan, pekerja itu mati. Tidak ada pengenalan atau pencocokan wajah.

### ALG-013 Teks isian

Berlaku untuk setiap teks yang diterima SSK: semua teks di badan JSON, kata kunci pencarian (`search`), dan rencana `ssk:bootstrap`. Berkas PDF dan logo diperiksa dengan aturannya sendiri. Nama pegawai, nama kantor, dan nama akun ditulis lewat layar platform, jadi di luar aturan ini. Isian rahasia pada slice lain (kata sandi) juga tidak termasuk.

1. **Bentuk baku.** Teks diubah ke NFC sebelum panjangnya diperiksa, dibandingkan, dan disimpan. Huruf yang sama tidak tersimpan dalam dua bentuk, jadi pencarian dan pemeriksaan kembar menemukannya. NFKC tidak dipakai, sebab ia mengubah isi, misalnya m² menjadi m2.
2. **Yang ditolak** ada di tabel ini. Tidak satu pun terlihat oleh pembaca, dan sebagian mengubah apa yang terbaca.

| Kelompok | Karakter | Diterima bila |
| --- | --- | --- |
| Karakter kendali | U+0000 sampai U+001F, U+007F sampai U+009F | tab (U+0009) dan baris baru (U+000A) di isian berbaris banyak |
| Pemisah baris lain | U+2028, U+2029 | tidak pernah; baris baru hanya U+000A |
| Pengatur arah tulisan | U+202A sampai U+202E, U+2066 sampai U+2069 | tidak pernah |
| Karakter lebar nol | U+200B, U+200C, U+200D, U+FEFF | U+200D yang menyambung dua emoji |
| Separuh pasangan | U+D800 sampai U+DFFF yang berdiri sendiri | tidak pernah |

3. **Isian berbaris banyak** ditandai `x-multiline` di kontrak. Pada S1 hanya keterangan agenda, uraian tugas, dasar penugasan, dan alasan. Isian lain satu baris. Formulir HTML menulis baris baru sebagai U+000D U+000A; pasangan itu disimpan sebagai satu U+000A. U+000D yang berdiri sendiri ditolak.
4. **Penolakan.** Jawabannya `400 VALIDATION_ERROR`. Setiap isian yang memuatnya disebut di `details.fields` dengan `code` HIDDEN_CHARACTER dan `position`. `position` adalah letak karakter pertama yang ditolak, dihitung per titik kode dari 0, dan satu baris baru dihitung satu; pesan untuk pembaca menghitung dari 1. Isi teksnya tidak ikut di jawaban, jejak audit, atau log. Galat isian lain ikut di jawaban yang sama.
5. **Tidak ada yang dihapus diam-diam.** Satu-satunya tempat karakter ini dibersihkan adalah teks yang ditempel di layar, karena terjadi di depan penulisnya, sebelum disimpan. Tab dan pemisah baris menjadi spasi di isian satu baris; di isian berbaris banyak pemisah baris lain menjadi baris baru. Selebihnya dihapus. Jumlahnya disebut di bawah isian itu. Baris baru biasa di teks yang ditempel diatur peramban dan tidak dihitung.
6. **Badan permintaan** wajib UTF-8 yang utuh dan paling dalam delapan tingkat. Urutan bita yang rusak ditolak seperti JSON yang rusak.

## Changelog

### 2026-12-24 - v0.3.14

- ALG-004: pemeriksaan buku nomor saat transaksi penerbitan ditutup membandingkan nomor tertinggi dengan pencacah pada akhir transaksi, supaya satu penerbitan dapat mengambil beberapa nomor SPD (REQ-026, #299).

### 2026-12-24 - v0.3.13

- ALG-007 butir 8 baru: unit yang dapat dipilih untuk agenda atau ST baru, dihitung server (REQ-001, REQ-006, #296).
- ALG-001: isian keempat `unitActive` pada jawaban agenda, dan syarat unit aktif saat agenda dibuat; syaratnya sudah dijaga basis data sejak S1/09 (REQ-005, #296).

### 2026-12-24 - v0.3.12

- ALG-001: tiga isian yang menyebut apa yang boleh dilakukan pembaca atas sebuah agenda, `createdByMe`, `mayDecide`, dan `mayCreateDutyOrder` (REQ-002, REQ-005, #294).
- ALG-001: konfirmasi menerima jabatan apa pun yang berlaku di unit itu, sebagai usulan OD-32. Sebelumnya tertulis pejabat langkah pertama ALG-003; kodenya tidak pernah begitu.

### 2026-12-24 - v0.3.11

- ALG-007 butir 7 baru: unit yang dipimpin seseorang menurut register pejabat, dan apa yang dibukanya (REQ-002, REQ-003, REQ-004, OD-31, #292).

### 2026-12-24 - v0.3.10

- ALG-002 butir 6: ST menjadi `signed` bersama dokumen ST-nya dan hanya oleh pemindai; garis waktu memuat waktunya, dan pencabutan selalu di bawahnya. Urutan kunci ST, dokumen, dan berkas ditulis (REQ-027, #288).

### 2026-12-24 - v0.3.9

- ALG-002: garis waktu memuat satu baris per perubahan status, termasuk pencabutan ST beserta alasannya, dan satu baris untuk penerbitan (REQ-013, #287).
- ALG-003: langkah yang belum diputuskan menyebut pemegang jabatan hari ini, bukan pejabat yang direncanakan saat pengajuan (#287).

### 2026-12-24 - v0.3.8

- ALG-013 baru: bentuk baku teks, karakter yang ditolak, isi penolakannya, dan pembersihan teks yang ditempel (REQ-081, #276). Dasarnya standar lintas-portofolio internal tentang validasi masukan (DL-190, DL-191); U+2028, U+2029, dan separuh pasangan ditambahkan di sini.

### 2026-12-23 - v0.3.7

- ALG-009 butir 13 baru: logo mana yang tercetak pada kop, kapan ditetapkan, dan ukurannya (REQ-080, OD-30, #251). Butir 1 merujuknya.

### 2026-12-23 - v0.3.6

- ALG-006: kapan kode sumber dana dan rekening diperiksa terhadap daftar bersama, dan apa yang disimpan baris biaya (REQ-079, #260).
- ALG-009 butir 10: yang dicetak kodenya, bukan keterangannya.

### 2026-12-22 - v0.3.5

- ALG-007 butir 6: unit seorang pegawai mengikuti masa kerja yang mencakup hari ini, jadi mutasi dan akhir masa kerja yang dicatat lebih awal berlaku pada harinya (REQ-033, REQ-007, REQ-078, #254). ALG-009 butir 12 merujuknya.

### 2026-12-22 - v0.3.4

- ALG-009 butir 12: jabatan mana yang dicetak bila pegawai naik pangkat atau pindah unit (REQ-078, #249). Tabel baris SPD merujuknya.

### 2026-12-22 - v0.3.3

- ALG-009: butir 6, 7, dan 8 sampai 11, tabel sepuluh baris SPD, dan cetakan untuk lima tujuan atau lebih (REQ-049, #250).

### 2026-12-22 - v0.3.2

- ALG-003: baris kepala UPTD bertugas mengikuti keputusan pemilik 15 Desember 2026 (OD-06); label usulan dihapus.

### 2026-12-18 - v0.3.1

- ALG-003: paragraf menjalankan keputusan (S1/16): wewenang dibaca ulang dari register, kapasitas tercatat, kunci ST lalu langkah, dan akhir peninjauan.

### 2026-12-17 - v0.3.0

- ALG-012: foto tamu wajib di kedua saluran, tidak dikoreksi, kolom Foto tamu pada tabel siapa melihat apa, dan butir 13 tentang penghapusan lebih awal (keputusan pemilik, OD-23 bagian foto).
- Jalur SPD selalu `paper` kini keputusan pemilik (OD-18).

### 2026-12-15 - v0.2.0

- ALG-012 buku tamu, kode QR, dan kata sandi titik.

### 2026-12-15 - v0.1.0

- Versi awal.
