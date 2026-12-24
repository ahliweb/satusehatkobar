# Kendali akses

## Metadata

- Version: `v0.2.10`
- Last updated: `2026-12-24`
- Changeset: `Bagian 7: kepala unit, termasuk Plt dan Plh, membaca dan memutuskan agenda unit yang ia pimpin (OD-31, #292). Sebelumnya: Bagian 2: siapa mengunggah, melepas, dan melihat logo kop surat (REQ-080, #251). Sebelumnya: Bagian 2: siapa mengisi, membaca, dan memakai daftar sumber dana dan kode rekening (REQ-079, #260). Bagian 4 dan 5 mengikutinya. Sebelumnya: Bagian 7: unit pengguna adalah tempat ia bekerja hari ini (REQ-033, #254). Sebelumnya: Bagian 2: siapa mencatat dan membaca pangkat, jabatan, dan tingkat biaya pegawai (REQ-078, #249). Sebelumnya: Bagian 5: akun yang dibebani terbaca pada cetakan SPD tanpa jumlah uang (REQ-034, #250). Sebelumnya: Bagian 4: kewajiban faktor kedua bagi pejabat dan admin lembaga ditegakkan kode (OD-11, REQ-077), dengan empat batasnya. Sebelumnya: Bagian 4: keputusan pemilik 22 Desember 2026 atas cara menegakkan MFA dan atas akun operator (OD-11). Sebelumnya: Bagian 4: verifikasi ulang memakai kode autentikator, bukan kata sandi; kewajiban MFA OD-11 belum ditegakkan kode; operator tidak punya tindakan berverifikasi ulang. Sebelumnya: Bagian 4: MFA wajib bagi pejabat dan admin lembaga, tidak bagi operator surat (OD-11). Bagian 10: siapa melihat foto tamu (OD-23) dan penunjukan petugas buku tamu (OD-24). Sebelumnya: bagian 10 buku tamu.`

Matriks izin per peran ada di [katalog akses](katalog/akses.md), dihasilkan dari `spec/access.yaml`. Izin yang tidak tercantum berarti ditolak.

## 1. Empat pertanyaan, empat lapisan

```mermaid
flowchart TD
    A[Permintaan] --> B{1 Punya izin?<br/>RBAC}
    B -->|tidak| X[403]
    B -->|ya| C{2 Dalam cakupan?<br/>unit, langkah, milik}
    C -->|tidak| Y[404]
    C -->|ya| D{3 Boleh untuk catatan ini?<br/>pemisahan tugas, status}
    D -->|tidak| Z[403 atau 409 dengan alasan]
    D -->|ya| E[4 Database<br/>RLS, trigger, batasan]
```

Diagram menunjukkan bahwa setiap permintaan harus lolos izin, cakupan, dan aturan catatan sebelum database memeriksanya sekali lagi.

Layar hanya mencerminkan jawaban lapisan ini. Menyembunyikan tombol bukan pengamanan.

## 2. Peran dan jabatan dibedakan

- **Peran** memberi akses ke layar dan operasi. Peran `pejabat` membuka antrean.
- **Jabatan** memberi wewenang memutuskan. Sumbernya register pejabat dengan tanggal berlaku. Jabatan kepala unit juga membuka agenda unit itu bagi pemegangnya (bagian 7).

Seseorang dengan peran `pejabat` tetapi tanpa jabatan yang berlaku melihat antrean kosong dan tidak dapat memutuskan apa pun.

**Jabatan yang dicetak pada surat** adalah hal ketiga: pangkat, nama jabatan, dan tingkat biaya seorang pegawai (REQ-078). Ia data pegawai dan tidak memberi wewenang apa pun.

- **Mencatat:** admin lembaga (`ssk.units.manage`), hanya untuk pegawai yang sekarang bekerja di unit dalam lembaganya. Unitnya dibaca dari data kepegawaian, bukan dipilih. Setelah pegawai pindah, lembaga barunya yang mencatat dan mengakhiri isian lama, mulai hari kepindahannya.
- **Mengubah:** isian yang tercatat tidak berubah dan tidak dihapus. Ia hanya berakhir pada tanggal mulai isian berikutnya, atau dibatalkan karena diganti. Database menolak yang lain (`sql/9029`).
- **Membaca:** daftar lengkap dengan tingkat biayanya hanya untuk admin lembaga. Pangkat dan jabatan juga tampil di pemilih pegawai (`ssk.units.read`, dalam cakupan pembacanya) dan pada ST yang boleh dibaca: milik pelaksananya, dan milik penanda tangan ST walaupun ia dari lembaga lain, misalnya Plt. dari dinas. Dari penanda tangan itu hanya jabatan yang berlaku hari itu yang terbuka; jabatan pejabat lain yang ikut menyetujui dan pegawai lain di lembaganya tetap tertutup.
- **Yang diperiksa database adalah lembaganya, bukan izinnya**, sama dengan tabel SSK yang lain. Di dalam satu lembaga, APIlah yang mencegah pegawai biasa mencatat jabatan atau membaca tingkat biaya rekannya.

**Daftar sumber dana dan kode rekening** (REQ-079, OD-05) satu untuk semua lembaga.

- **Mengisi:** hanya admin lembaga dinas, yaitu pemegang `ssk.budget_codes.manage` yang cakupannya memuat unit tingkat dinas. Admin lembaga puskesmas dan UPTD memegang peran dan izin yang sama, tetapi ditolak API dan database.
- **Membaca:** semua peran yang membuat, memutuskan, atau memeriksa biaya, di semua lembaga. Daftarnya tidak memuat jumlah uang dan bukan milik satu lembaga.
- **Memakai:** baris biaya ST hanya menerima butir yang aktif. Database memeriksanya sekali lagi saat baris itu ditulis.

**Logo kop surat** (REQ-080, OD-30) memakai izin unit yang sudah ada, bukan izin baru.

- **Mengunggah dan melepas:** admin lembaga (`ssk.units.manage`, dengan faktor kedua). Logo daerah tercetak pada surat semua lembaga, jadi hanya admin lembaga dinas yang boleh menggantinya. Logo sebuah UPTD hanya diganti admin UPTD itu; admin dinas pun tidak, karena UPTD bukan bagian lembaganya. API dan database memeriksa keduanya.
- **Melihat:** layarnya hanya memuat bagian logo bagi admin lembaga. API menjawab setiap pemegang `ssk.units.read` dengan logo daerah dan logo lembaga dalam cakupannya, dan database membuka gambarnya bagi setiap aktor SSK di tenant itu, karena pembaca surat harus dapat mencetak logonya. Logo bukan data pribadi dan bukan rahasia.

## 3. Pemisahan tugas

SOD-01 sampai SOD-09 ada di katalog. SOD-01 sampai SOD-04 ditegakkan trigger database karena pelanggarannya menyangkut uang dan keabsahan surat. SOD-08 juga, karena satu akun dengan peran ganda membuka data internal ke luar. Sisanya ditegakkan batasan `CHECK` antara penyusun dan penerbit.

Bila tidak ada pejabat yang memenuhi syarat, pengajuan ditolak dengan `NO_ELIGIBLE_APPROVER` dan menyebut langkahnya. Admin lalu menetapkan Plh. Sistem tidak pernah melewati langkah karena kekurangan orang.

## 4. Verifikasi ulang

Menetapkan atau mengakhiri pejabat, menerbitkan alur, menerbitkan templat, dan mencabut dokumen meminta kode autentikator sekali lagi, atau kode pemulihan. Kata sandi saja tidak diterima, jadi akun tanpa faktor kedua tidak dapat melakukannya. Menyetujui ST tidak, karena dilakukan puluhan kali sehari; penggantinya faktor kedua yang wajib terdaftar dan diminta saat masuk. MFA wajib bagi peran `pejabat` dan `admin_lembaga`, tidak bagi `operator_surat` (OD-11, keputusan pemilik 17 Desember 2026).

**Cara kewajiban itu ditegakkan (OD-11, REQ-077).** Dua puluh satu izin di [katalog akses](katalog/akses.md) bertanda †: izin yang hanya dipegang `pejabat` atau `admin_lembaga`. Akun yang belum mendaftarkan faktor kedua ditolak memakainya dengan `403 MFA_ENROLMENT_REQUIRED`, dan penolakan itu masuk log keputusan akses. Dua belas di antaranya sudah punya rute: sebelas yang disebut pilihan pemilik 22 Desember 2026, dan `ssk.budget_codes.manage`, yang ditambahkan sesudahnya dengan aturan yang sama. Sembilan lainnya belum punya rute, ditandai di spesifikasi dengan aturan itu juga, dan baru ditegakkan saat rutenya dibangun. Tanpa faktor, pejabat atau admin lembaga tetap dapat masuk dengan kata sandi dan memakai izin yang tidak bertanda, misalnya membaca ST. Ia tidak dapat membuka antrean persetujuan, memutuskan, mendaftarkan unit, atau menyusun alur dan templat. Setelah faktornya terdaftar, platform meminta kode itu setiap kali ia masuk (kebijakan MFA tenant bawaan, `optional`, menantang akun yang sudah mendaftarkan faktor).

Layar antrean persetujuan, yang pintu masuknya izin bertanda, mengatakan apa yang kurang dan menunjuk ke Akun saya (`/admin/account`). Tujuh layar lain yang menyembunyikan tombol karena alasan itu menampilkan pemberitahuan yang sama, hanya kepada akun yang memegang izin tombol di layar itu: pejabat tanpa faktor yang membuka layar unit tidak melihatnya, karena tombol di sana milik admin lembaga dan tidak akan muncul setelah ia mendaftar. Di beranda, daftar ST yang menunggu keputusan pejabat itu tidak dimuat, dan layar mengatakan daftar itu tidak ditampilkan, bukan bahwa tidak ada yang menunggu. Pemberitahuan itu bukan otorisasi; yang menolak tetap API.

Empat batas aturan ini. Tanda itu melekat pada izin, bukan pada peran atau cakupan, jadi siapa pun yang diberi izin bertanda terkena, apa pun perannya, termasuk akun pemilik tenant, yang memegang semua izin. Sebaliknya, izin yang juga dipegang peran lain tidak bertanda: `ssk.agendas.cancel` dipegang pegawai untuk agendanya sendiri dan pejabat untuk agenda unitnya, jadi API tetap menerima pembatalan agenda unit dari pejabat tanpa faktor kedua. Layarnya tidak menawarkan tombol itu untuk agenda orang lain, karena layar mengenali pejabat dari izin konfirmasi, yang bertanda. Token mesin tidak pernah dapat memakai izin bertanda. Dan server harus menyalakan MFA ([penerapan.md](penerapan.md) langkah 3): tanpa itu tidak seorang pun dapat mendaftar, pemegang izin bertanda yang belum terdaftar tetap ditolak, dan pemeriksaan kesiapan keamanan (`security:readiness`) gagal.

Semua tindakan berverifikasi ulang di atas milik `admin_lembaga` atau `pejabat`; tidak satu pun milik `operator_surat`. Akun operator karena itu tidak pernah diminta faktor kedua maupun verifikasi ulang, termasuk saat menerbitkan nomor dan dokumen. Pemilik menerima keadaan itu sebagai risiko (OD-11, 22 Desember 2026).

## 5. Auditor dan pembaca cetakan

Auditor membaca semua unit tanpa hak tulis. Penetapannya wajib bertanggal akhir, dan setiap pembukaan dokumen serta biaya olehnya diaudit seperti pengguna lain.

Operator surat tidak punya izin biaya: di layar ia hanya melihat keterangan berbiaya (TST-034-1). Formulir SPD menurut Lampiran I meminta akun yang dibebani, jadi cetakannya memuat akun itu, atau sumber dananya bila kode rekening kosong (REQ-034, ALG-009 butir 10). Jumlah uang tidak ikut. Kedua isian itu dipilih dari daftar bersama (REQ-079), jadi pembuat tidak dapat menulis jumlah uang di sana. ST yang diajukan sebelum daftar itu berlaku tetap mencetak teks yang ditulis waktu itu. Siapa pun yang boleh membuka cetakan (`ssk.documents.read`) melihatnya, bersama NIP lengkap, dan setiap pembukaan dicatat di jejak audit. Di database, keduanya disalin saat pengajuan ke bagian putaran yang dijaga izin yang sama; baris biayanya tetap tertutup.

## 6. Pengelola teknis

Administrator platform mengelola tenant dan akun. Peran itu tidak mendapat izin `ssk.*`, sehingga tidak dapat membaca ST lewat aplikasi. Akses langsung ke database tetap mungkin bagi pengelola server; pengendaliannya prosedur, bukan kode.

## 7. Hierarki internal

Cakupan `unit` mencakup unit itu dan turunannya **di dalam lembaga yang sama**. Unit pengguna adalah tempat ia bekerja hari ini menurut data kepegawaian ([algoritma.md](algoritma.md) ALG-007 butir 6): mutasi yang dicatat lebih awal baru memindahkan aksesnya pada harinya. Kepala puskesmas melihat agenda pustu dan poskesdes di bawahnya, tetapi tidak agenda puskesmas lain. ST lebih sempit: pejabat membacanya saat langkahnya tiba, dan sesudahnya.

**Agenda unit yang dipimpin** terbuka bagi peran `pejabat` di mana pun ia bekerja (OD-31, ALG-007 butir 7). Selama register pejabat mencatat seseorang sebagai kepala sebuah unit, baik definitif, Plt, maupun Plh, ia membaca, mengonfirmasi, mengembalikan, dan membatalkan agenda unit itu. Begitu masanya habis atau diakhiri, agenda itu dijawab tidak ditemukan. Siapa yang boleh memutuskan tidak berubah: setiap pemegang jabatan yang berlaku di unit itu, bukan hanya kepalanya. Yang baru hanya bahwa kepalanya melihat agenda itu juga bila ia bekerja di unit lain. Cakupan ini sempit:

- Unit di bawahnya tidak ikut. Plt. Kepala Puskesmas dari dinas melihat agenda atas nama puskesmas itu, tetapi tidak agenda pustu dan poskesdes di bawahnya.
- Jabatan lain di register, misalnya sekretaris, verifikator keuangan, atau penerbit SPD, tidak membukanya.
- Ia tidak dapat membuat agenda atau ST untuk unit yang ia pimpin bila bukan di sana ia bekerja.

Dinas tidak otomatis membaca agenda atau ST semua UPTD. Yang membaca lintas lembaga hanya auditor. Bila dinas menghendaki pengawasan rutin, dasbor S4 adalah tempatnya.

## 8. Mitra wilayah

```mermaid
flowchart LR
    AG[Agenda internal] -->|pejabat unit menulis ringkasan| SH[Jadwal yang dibagikan]
    SH --> K1[Pusat, provinsi<br/>rekap]
    SH --> K2[Kabupaten, kecamatan, desa<br/>jadwal dan rekap]
    SH --> K3[RW<br/>jadwal semua RT-nya]
    SH --> K4[RT<br/>jadwal RT-nya]
    ST[ST, biaya, nama pegawai,<br/>persetujuan, surat] -.-x SH
```

Diagram menunjukkan bahwa mitra hanya mencapai ringkasan yang sengaja dibagikan; tidak ada jalur dari ST ke luar.

| Jenjang | Jadwal | Rekap | Menandai diterima |
| --- | --- | --- | --- |
| Pusat, provinsi | tidak | ya | tidak |
| Kabupaten | ya, semua yang dibagikan | ya | tidak |
| Kecamatan, desa atau kelurahan | ya, wilayahnya | ya | ya |
| RW | ya, RW itu dan semua RT-nya | tidak | ya |
| RT | ya, RT itu saja | tidak | ya |

Aturannya di ALG-008. Pembatasnya:

1. **Bukan akses publik.** Setiap pembaca memiliki akun bernama, dasar penunjukan, dan tanggal akhir. Tidak ada tautan yang dapat dibuka tanpa masuk.
2. **Pintu sendiri.** Mitra memakai rute `/api/v1/ssk/external` dan kerangka layar sendiri, tanpa menu admin.
3. **Tertutup sejak awal.** Agenda tidak terlihat sampai dibagikan. Lupa membagikan berarti mitra tidak tahu, bukan data bocor.
4. **Tanpa tulis selain tanda terima.** Mitra tidak dapat mengubah jadwal, dan tidak ada kolom komentar yang dapat memuat nama warga.

Masuk memakai undangan platform, yang saat ini mensyaratkan alamat e-mail. Banyak ketua RT mungkin tidak memakainya; cara lain diputuskan di OD-13. Sampai saat itu, desa dapat meneruskan jadwal seperti biasa.

## 9. Tanda tangan elektronik

Menandatangani memerlukan empat hal sekaligus: peran `pejabat`, jabatan penanda tangan yang berlaku hari ini, sertifikat BSrE yang aktif, dan OTP miliknya. Tidak ada peran yang dapat menandatangani atas nama orang lain, termasuk administrator platform.

Satu operasi terbuka tanpa akun, yaitu halaman keaslian. Pemeriksa spesifikasi menolak operasi terbuka lain, operasi terbuka yang menulis, dan bentuk jawaban yang tidak ditinjau.

## 10. Buku tamu

Dua peran baru, keduanya untuk [buku tamu](buku-tamu.md):

- **Petugas buku tamu** bekerja dalam cakupan unit titiknya. Ia satu-satunya peran yang mencatat, mengoreksi, dan membatalkan kunjungan, dan bersama auditor satu-satunya yang melihat nomor HP utuh dan tanda tangan (`ssk.guest_contacts.read`). Peran ini boleh dirangkap dengan peran pegawai, misalnya oleh staf tata usaha. Pemegangnya, termasuk satpam yang bukan ASN, ditunjuk admin lembaga per titik dengan akun bertanggal akhir (OD-24).
- **Foto tamu** (`ssk.guest_photos.read`, OD-23) terlihat oleh petugas buku tamu di titiknya, auditor, dan pegawai yang dituju pada kunjungan itu, dan tidak oleh pejabat atau admin lain. Pegawai yang dituju tetap tidak melihat nomor HP utuh dan tanda tangan. Setiap pembukaan foto dicatat di jejak audit.
- **Tamu lewat QR** bukan akun. Sesinya dibuka dari token di kode QR, dan dari kata sandi titik bila admin menyalakannya. Sesi itu terikat pada satu titik dan satu versi QR, hanya dapat membuat satu kunjungan dan menandai pulang kunjungan itu, dan tidak pernah dapat membaca kunjungan lain atau daftar pegawai.

Pemeriksa spesifikasi menegakkan dua hal untuk peran tamu, sama seperti untuk mitra: izinnya tidak pernah dimiliki peran lain, dan hanya rute di bawah `/api/v1/ssk/guest/` yang memakainya. Cakupan baru `dituju` membuat pegawai hanya melihat kunjungan yang menyebut dirinya.

## Changelog

### 2026-12-24 - v0.2.10

- Bagian 2 dan 7: kepala unit membaca dan memutuskan agenda unit yang ia pimpin selama masa jabatannya, juga bila ia bekerja di unit lain (REQ-003, OD-31, #292). Tidak ada izin baru.

### 2026-12-23 - v0.2.9

- Bagian 2: logo daerah hanya diganti admin lembaga dinas, logo UPTD hanya oleh admin UPTD itu (REQ-080, OD-30, #251). Tidak ada izin baru.

### 2026-12-23 - v0.2.8

- Bagian 2: daftar bersama sumber dana dan kode rekening diisi admin lembaga dinas saja (REQ-079, OD-05, #260).
- Bagian 4: izin mengisi daftar itu bertanda faktor kedua; hitungannya menjadi dua puluh satu izin, dua belas di antaranya punya rute.
- Bagian 5: akun yang tercetak pada SPD berasal dari daftar, bukan teks bebas.

### 2026-12-22 - v0.2.7

- Bagian 7: unit pengguna mengikuti masa kerja yang mencakup hari ini, bukan mutasi yang belum tiba harinya (REQ-033, #254).

### 2026-12-22 - v0.2.6

- Bagian 2: jabatan yang dicetak pada surat dibedakan dari jabatan yang memberi wewenang, dengan aturan siapa mencatat dan siapa membacanya (REQ-078, #249).

### 2026-12-22 - v0.2.5

- Bagian 5: pembaca cetakan SPD melihat akun yang dibebani tanpa jumlah uang (REQ-034, #250).

### 2026-12-22 - v0.2.4

- Bagian 4: kewajiban faktor kedua ditegakkan. Dua puluh izin yang hanya dipegang `pejabat` atau `admin_lembaga` bertanda di spesifikasi; sebelas yang sudah punya rute, yang disebut pilihan pemilik 22 Desember 2026, ditolak platform dengan `403 MFA_ENROLMENT_REQUIRED` bagi akun tanpa faktor terdaftar (REQ-077).
- Bagian 4: tujuh layar memberi tahu apa yang kurang; empat batas aturan (melekat pada izin, izin bersama tidak bertanda, token mesin, MFA harus menyala di server) dicatat.
- Bagian 4: akun operator tetap tanpa faktor kedua dan tanpa verifikasi ulang, diterima pemilik sebagai risiko. Tidak berubah.

### 2026-12-22 - v0.2.3

- Bagian 4: pemilik memutuskan cara menegakkan MFA bagi pejabat dan admin lembaga (tanda wajib faktor kedua pada izin yang hanya mereka pegang) dan menerima akun operator tanpa verifikasi ulang sebagai risiko. Penandaannya belum ada di kode.

### 2026-12-22 - v0.2.2

- Bagian 4 disesuaikan dengan kontrak dan kode: verifikasi ulang hanya menerima kode autentikator atau kode pemulihan. Kalimat lama menyebut kata sandi, yang tidak pernah diterima.
- Bagian 4: kewajiban MFA saat masuk (OD-11) dicatat belum ditegakkan kode.
- Bagian 4: kalimat bahwa operator diminta kata sandi sekali lagi dihapus. Tidak ada tindakan berverifikasi ulang yang menjadi hak operator, jadi kalimat itu tidak pernah berlaku. Cara menutup celahnya keputusan pemilik.

### 2026-12-17 - v0.2.1

- Bagian 4: MFA wajib bagi `pejabat` dan `admin_lembaga`, tidak bagi `operator_surat` (OD-11, keputusan pemilik).
- Bagian 10: izin `ssk.guest_photos.read` (OD-23) dan penunjukan petugas buku tamu (OD-24).

### 2026-12-15 - v0.2.0

- Bagian 10 tentang buku tamu.

### 2026-12-15 - v0.1.0

- Versi awal.
