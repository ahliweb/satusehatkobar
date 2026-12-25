# Model ancaman

## Metadata

- Version: `v0.3.20`
- Last updated: `2026-12-25`
- Changeset: `THR-002: ekspor yang mati karena kehabisan memori (REQ-036, #314). Sebelumnya: THR-002: folder ekspor yang dihentikan atau gagal (REQ-036, #312). Sebelumnya: THR-001: cakupan agenda kepala unit mengikuti register pejabat (OD-31, #292). Sebelumnya: THR-011: status ditandatangani hanya bersama pindaian yang bersih (REQ-027, #288). Sebelumnya: THR-029 baru: teks yang tampil lain dari isinya (REQ-081, #276). Sebelumnya: THR-011: unggahan logo kop surat (REQ-080, #251). Sebelumnya: THR-006: sumber dana dan kode rekening hanya dari daftar bersama (REQ-079, #260); THR-002: sisa risikonya mengikuti. Sebelumnya: THR-003: sisa risikonya menunjuk OD-29. Sebelumnya: THR-001: cakupan unit dan lembaga mengikuti masa kerja yang mencakup hari ini, dan sisa risikonya; THR-002: admin lembaga mengetahui hari pegawainya pindah atau berhenti (REQ-033, #254). Sebelumnya: THR-002 dan THR-006: jabatan pegawai dan tingkat biayanya dicatat admin lembaga (REQ-078, #249). Sebelumnya: THR-002: akun yang dibebani tercetak pada SPD tanpa jumlah uang (REQ-034, #250). Sebelumnya: THR-008: kewajiban faktor kedua bagi pejabat dan admin lembaga ditegakkan kode (OD-11, REQ-077); sisa risikonya ditulis ulang. Sebelumnya: THR-008: risiko akun operator diterima pemilik, dan cara menegakkan MFA diputuskan (OD-11). THR-011: batas umur tanda tangan 7 hari (OD-26). Sebelumnya: THR-008: MFA wajib (OD-11) belum ditegakkan kode, dan akun operator tidak punya verifikasi ulang. Sebelumnya: THR-012: mitigasi menurut adaptor bucket, celah, dan sisa risikonya (ADR-SSK-0015). Sebelumnya: THR-011: adaptor clamd ada, celah tinggal pemasangan dan batas umur tanda tangan (ADR-SSK-0008). Sebelumnya: THR-002: ekspor keluar memuat biaya dan NIP lengkap, mitigasi dan sisa risikonya (ADR-SSK-0016). Sebelumnya: THR-011: port pemindai ada, produk belum dipilih. Sebelumnya: Mitigasi THR-003, THR-004, THR-005, THR-007, dan THR-008 untuk keputusan di server (S1/16): wewenang dibaca ulang pada saat keputusan, tiga larangan oleh trigger, sidik jari isi yang dilihat, dokumen hanya untuk ST yang disetujui. Sebelumnya: Mitigasi THR-002 mencakup cuplikan putaran (S1/15): tersamar, NIP lengkap dan biaya di bagian terpisah dengan izin sendiri. Sebelumnya: Menambah THR-028 untuk foto tamu (keputusan pemilik 17 Desember 2026, OD-23 bagian foto): foto wajib di kedua saluran, dilihat petugas, auditor, dan pegawai yang dituju. Sebelumnya: aliran 12 dan 13 serta THR-024 sampai THR-027 untuk buku tamu (slice T1).`

Metode: STRIDE atas aliran data di [blueprint.md](blueprint.md) §4. Pemeriksaan kedua dilakukan setelah kontrak API dan prototipe ada; hasilnya di bagian akhir.

```mermaid
flowchart LR
    A[Pegawai] -->|1 isi ST| B[API SSK]
    C[Pejabat] -->|2 keputusan| B
    D[Operator] -->|3 terbit, unggah| B
    E[Admin] -->|4 pejabat, alur, templat| B
    B -->|5 RLS| F[(Database)]
    B -->|6 berkas| G[(Objek privat)]
    B -->|7 peristiwa| H[Pemberitahuan]
    K[Mitra wilayah<br/>pusat sampai RT] -->|8 baca jadwal dan rekap| B
    B -->|9 PDF dan OTP| I[Esign Client Service<br/>jaringan daerah]
    L[Pemindai kode QR] -->|10 keaslian| B
    B -->|11 naskah dan nomor| J[SRIKANDI]
    M[Petugas buku tamu] -->|12 catat tamu| B
    N[Tamu dengan kode QR<br/>tanpa akun] -->|13 isi sendiri| B
```

Diagram menunjukkan tiga belas aliran yang diperiksa; setiap ancaman di bawah menyebut aliran tempatnya muncul.

## Ancaman

Nilai risiko adalah penilaian perancang (kemungkinan x dampak), bukan hasil pengukuran.

### THR-001 Membaca data unit lain

- **Aliran:** 1, 5. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** mengganti ID pada alamat ST, atau daftar yang lupa menyaring unit.
- **Mitigasi:** cakupan dihitung server; cakupan unit dan lembaga mengikuti masa kerja yang mencakup hari ini, jadi berpindah pada hari mutasi dan habis pada hari berhenti; cakupan agenda seorang kepala unit juga mengikuti register pejabat, hanya untuk unit yang ia pimpin dan hanya selama masa jabatannya (OD-31); RLS `FORCE` per tenant; di luar cakupan dijawab 404, bukan 403, agar keberadaan ST tidak terungkap.
- **Bukti yang dituntut:** TST-033-1, TST-033-2, TST-033-3, TST-003-3, TST-003-4, uji akses silang setiap rute.
- **Sisa risiko:** akses yang tidak berasal dari unit tidak ikut habis: ST dan agenda miliknya sendiri, langkah persetujuan selama jabatannya terdaftar, dan bacaan auditor. Itu berakhir setelah peran, akun, atau jabatannya dicabut ([runbook-operasi.md](runbook-operasi.md) bagian 6). Menetapkan seseorang sebagai kepala unit juga membuka agenda unit itu baginya, termasuk bagi pegawai lembaga lain; penjagaannya sama dengan THR-003.

### THR-002 Data pribadi terbuka lebih dari perlu

- **Aliran:** 1, 2, 3. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** NIP penuh di hasil pencarian, angka biaya di layar operator, nama di log; folder ekspor keluar, yang memuat semuanya, dibaca orang yang tidak berhak.
- **Mitigasi:** NIP disamarkan di server; biaya berada di operasi terpisah dengan izin sendiri; payload peristiwa hanya berisi ID; cuplikan putaran tidak memuat NIP lengkap maupun biaya (CHECK di database), keduanya ada di bagian putaran yang dibaca dengan izin biaya atau `ssk.documents.read` dan dibuktikan dengan peran runtime. Pangkat, jabatan, dan tingkat biaya pegawai ditulis dan didaftar menurut unit tempat orangnya bekerja, di API dan di database; dari orang di luar cakupannya, pembaca sebuah ST hanya membaca milik pelaksana dan jabatan penanda tangannya yang berlaku hari itu (`sql/9029`). Ekspor keluar berjalan dengan peran basis data sendiri yang dikirim tanpa login dan dibuka operator untuk satu ekspor; ia menuntut dan mencatat ID pengguna operator. Ekspor yang gagal atau dihentikan menghapus foldernya; bila tidak bisa, operator dan jejak audit mengetahuinya. Kegagalan yang tidak bisa dicatat di audit dikatakan ke operator. Dari tabel SSK, peran pekerja tidak dapat membaca biaya, NIP lengkap, atau isi surat (`sql/9027`).
- **Bukti yang dituntut:** TST-034-1, TST-034-3, TST-034-4, TST-035-1, TST-035-3, TST-036-2, TST-036-3, TST-036-4, TST-036-5, TST-036-6, TST-078-4, TST-078-7.
- **Sisa risiko:** pembaca cetakan SPD melihat akun yang dibebani, atau sumber dananya bila kode rekening kosong, karena formulir Lampiran I memintanya (REQ-034). Jumlah uang tidak ikut, dan kedua isian itu dipilih dari daftar bersama (REQ-079), jadi pembuat tidak dapat menulis angka di sana. ST yang diajukan sebelum daftar itu berlaku tetap mencetak teks yang ditulis waktu itu. Siapa pun yang memegang folder ekspor melihat biaya dan NIP lengkap di luar pembatasan aplikasi; yang melindunginya adalah volume terenkripsi offline dan pemusnahan setelah 30 hari ([penerapan.md](penerapan.md) bagian 14). Ekspor yang dimatikan paksa, juga karena kehabisan memori, dapat meninggalkan folder `.partial` di volume itu, dan jejak auditnya hanya memuat catatan mulai. Di server yang menyimpan core dump, proses ekspor yang mati karena galat program meninggalkan isi memorinya di disk server itu. Pemegang DSN peran ekspor dapat membaca tenant mana pun. Peran pekerja tetap membaca NIP di data kepegawaian platform (`awcms_hr_employments`), menurut hak baca hulu (`sql/280`). ID operator adalah pernyataan yang dicocokkan dengan tenant, bukan bukti siapa yang mengetik perintahnya. Admin lembaga yang mencoba mencatat jabatan pada atau sesudah hari seorang pegawainya pindah atau berhenti diberi tahu harinya, juga bila belum diumumkan; pesannya tidak membedakan pindah dari berhenti dan tidak menyebut tujuannya (REQ-078).

### THR-003 Keputusan oleh orang yang tidak menjabat

- **Aliran:** 2, 4. **Jenis:** pemalsuan identitas. **Risiko:** tinggi.
- **Cara:** peran lama belum dicabut, masa Plt sudah lewat, atau admin menunjuk dirinya sendiri.
- **Mitigasi:** wewenang dibaca dari register pejabat pada saat keputusan; penetapan pejabat perlu verifikasi ulang, nomor keputusan, dan diaudit. Di server (S1/16) pemeriksaan itu ada dua kali: aplikasi menolak dengan `NOT_OFFICE_HOLDER`, dan trigger tabel keputusan menolak lagi bila jabatan itu sudah dicabut atau masa Plt-nya lewat; kapasitas (definitif, Plt, Plh) tercatat pada keputusan.
- **Bukti yang dituntut:** TST-017-1, TST-017-2.
- **Sisa risiko:** admin lembaga masih dapat menetapkan pejabat palsu, termasuk dirinya sendiri. Tinjauan register berkala oleh auditor diusulkan di [proses-dan-sop.md](proses-dan-sop.md) dan menunggu keputusan pemilik (OD-29).

### THR-004 Menyetujui perjalanan sendiri

- **Aliran:** 2. **Jenis:** peningkatan hak. **Risiko:** tinggi.
- **Cara:** kepala unit menjadi pelaksana, atau satu orang memegang dua jabatan.
- **Mitigasi:** tiga larangan (SOD-01, SOD-02, SOD-03) ditegakkan trigger database, bukan hanya layar; antrean tidak memuat ST yang dibuat, diajukan, atau dilaksanakan pemegang jabatan itu, dan keputusan dengan nomor langkah dari ST lain ditolak. Dicoba dengan pernyataan yang melewati aplikasi (TST-018-1, TST-018-2).
- **Sisa risiko:** unit kecil mungkin kehabisan pejabat. Jalan keluarnya OD-06, bukan pengecualian diam-diam.

### THR-005 Isi berubah setelah dilihat

- **Aliran:** 2, 3. **Jenis:** pengubahan data. **Risiko:** tinggi.
- **Cara:** pemohon mengajukan ulang saat pejabat sedang membaca; dokumen diubah setelah terbit.
- **Mitigasi:** keputusan menyertakan SHA-256 isi yang dilihat; putaran dan dokumen terbit tidak dapat diubah. Keputusan atas putaran yang sudah diganti pengajuan ulang, atau dengan sidik jari lain, ditolak aplikasi dan trigger dengan `STALE_ROUND`.
- **Bukti yang dituntut:** TST-011-2, TST-025-2.

### THR-006 Biaya dimanipulasi atau ganda

- **Aliran:** 1. **Jenis:** pengubahan data. **Risiko:** tinggi.
- **Cara:** total kiriman klien dipercaya; satu pegawai pada dua perjalanan berbiaya di tanggal sama; admin lembaga mencatat tingkat biaya yang lebih tinggi daripada hak pegawainya, atau mengubahnya setelah surat terbit; sumber dana atau kode rekening ditulis sembarang, sehingga biaya terekap di tempat yang salah.
- **Mitigasi:** jumlah dihitung database; sumber dana dan kode rekening hanya diterima bila aktif di daftar bersama, yang hanya dapat diisi admin lembaga dinas; API dan database memeriksanya saat baris biaya disimpan, dan API sekali lagi saat ST diajukan (REQ-079); bentrok diperiksa di dalam transaksi pengajuan dengan kunci per pegawai; isian jabatan tidak dapat diubah atau dihapus, setiap pencatatan masuk jejak audit, dan pembatalan menyimpan nama dan waktunya (isian yang berakhir karena ada yang baru terlacak lewat pencatatan yang baru itu); surat yang terbit membawa salinannya sendiri.
- **Bukti yang dituntut:** TST-078-2, TST-078-3, TST-079-2, TST-079-3, TST-079-5.
- **Sisa risiko:** perjalanan yang dibuat di luar SSK tidak terlihat. Daftar bersama memastikan kodenya ada, bukan bahwa kode itu tepat untuk kegiatannya; yang menilainya tetap pejabat keuangan. Tingkat biaya tidak dicocokkan dengan golongan pegawai dan tidak tampil di layar persetujuan; yang melihatnya adalah admin lembaga dan pembaca cetakan SPD, termasuk penerbitnya sebelum menandatangani.

### THR-007 Alur dilonggarkan lewat konfigurasi

- **Aliran:** 4. **Jenis:** peningkatan hak. **Risiko:** tinggi.
- **Cara:** admin menerbitkan kebijakan tanpa pejabat akhir, atau mengganti alur ST yang berjalan.
- **Mitigasi:** kebijakan tanpa langkah akhir tak bersyarat tidak dapat diterbitkan; penerbit berbeda dari penyusun; ST berjalan memakai versi lama. ST hanya menjadi `approved` bila langkah akhir kebijakan itu disetujui dan tidak ada langkah tersisa (trigger, S1/16), dan dokumen hanya ditulis untuk ST `approved` (TST-016-2).

### THR-008 Menyangkal keputusan

- **Aliran:** 2, 3. **Jenis:** penyangkalan. **Risiko:** sedang.
- **Cara:** pejabat mengatakan tidak pernah menolak atau mencabut.
- **Mitigasi:** buku keputusan hanya tambah, memuat jabatan, kapasitas, alasan, waktu, dan sidik jari isi; aplikasi tidak punya hak UPDATE atau DELETE. Setiap keputusan dan setiap penolakannya diaudit dengan kode saja (`ssk.approval.decided` dan `ssk.approval.decision_refused`).
- **Sisa risiko:** akun yang dipinjamkan. Diatasi kebijakan dan faktor kedua yang wajib bagi pejabat dan admin lembaga (OD-11, REQ-077): izin yang hanya dipegang kedua peran itu ditolak bagi akun tanpa faktor terdaftar (`403 MFA_ENROLMENT_REQUIRED`, [access-control.md](access-control.md) bagian 4), dan akun yang sudah mendaftar diminta kodenya setiap kali masuk. Aturan itu memeriksa bahwa faktor terdaftar, bukan siapa yang memegang perangkatnya: akun yang dipinjamkan bersama perangkatnya hanya ditahan kebijakan. Akun operator surat tidak wajib MFA dan tidak punya tindakan berverifikasi ulang, jadi peminjaman akun operator hanya ditahan kebijakan. Pemilik menerima risiko itu (OD-11, 22 Desember 2026): operator hanya dapat menerbitkan ST yang sudah disetujui pejabat, dan setiap penerbitan, juga yang ditolak, tercatat di audit.

### THR-009 Pemberitahuan membocorkan isi

- **Aliran:** 7. **Jenis:** pengungkapan informasi. **Risiko:** sedang.
- **Cara:** nama pelaksana atau tujuan tampil di pemberitahuan yang terlihat orang lain.
- **Mitigasi:** notifikasi perangkat hanya berisi kode pelacakan dan tautan; isi dibuka setelah masuk. Notifikasi perangkat mati sejak awal.

### THR-010 Nomor surat ganda atau dikarang

- **Aliran:** 3. **Jenis:** pengubahan data. **Risiko:** tinggi.
- **Cara:** dua operator menerbitkan bersamaan; nomor dicadangkan lalu dipakai surat lain.
- **Mitigasi:** baris pencacah dikunci di transaksi penerbitan; batasan unik; nomor batal tetap tercatat.
- **Sisa risiko:** nomor yang diberikan buku manual atau sistem lain pada urutan yang sama (OD-01, OD-03).

### THR-011 Unggahan berbahaya

- **Aliran:** 3, 6. **Jenis:** pengubahan data, gangguan layanan. **Risiko:** sedang.
- **Cara:** berkas berbahaya bernama PDF, atau berkas sangat besar.
- **Mitigasi:** tipe diperiksa dari isi; batas 10 MB sebelum dibaca penuh; tidak dapat diunduh sebelum pemindaian bersih; disajikan sebagai lampiran. Pemindaiannya gagal tertutup ([ADR-SSK-0008](adr/0008-pemindaian-pindaian.md)): PDF berisi skrip, aksi peluncuran, atau berkas tertanam ditolak, lalu hanya jawaban bersih dari `clamd` dengan tanda tangan yang cukup baru yang membuka berkas. Jawaban lain menahannya.
- **Status tanpa berkas:** sebuah dokumen menjadi ditandatangani hanya bersama pindaiannya sendiri yang bersih, dan ST hanya bersama dokumen ST-nya. Database menolak permintaan pengguna yang menulis status itu, dan peran pemindai tidak dapat mengubah ST ke status lain (ALG-002 butir 6).
- **Daemonnya sendiri mengurai berkas asing**, jadi ia berjalan tanpa root dan tanpa kapabilitas, dengan sistem berkas hanya-baca. Jaringannya hanya dipakai `jobs` dan tidak punya jalan keluar. Tanda tangannya diunduh kontainer lain, dan daemon tidak dapat mengubahnya. Ia tidak memegang kredensial basis data atau penyimpanan.
- **Berkas yang mematikan daemon** hanya menahan dirinya sendiri: Docker menyalakan daemonnya lagi, pekerjaan menunggu paling lama dua menit lalu meneruskan ke berkas berikutnya, dan lognya menyebut berkas itu.
- **Logo kop surat** adalah unggahan kedua dan tidak lewat pemindai, karena SSK hanya menampilkannya sebagai gambar dan tidak menawarkannya untuk diunduh. Yang diterima hanya PNG dan JPEG menurut isinya, paling besar 1 MiB dan 4000 piksel per sisi; SVG ditolak karena dapat memuat skrip. Pengirimnya hanya admin lembaga dengan faktor kedua. Gambar disajikan dengan tipe yang ditetapkan dari isi dan `nosniff`, dan halaman cetak tidak menjalankan skrip (REQ-080).
- **Celah:** `clamd` belum dipasang di server mana pun. Sampai dipasang, setiap unggahan ditahan. Batas umur tanda tangannya 7 hari (OD-26, keputusan pemilik 22 Desember 2026).
- **Sisa risiko:** pemindai hanya mengenali ancaman yang sudah punya tanda tangan. Aliran PDF yang rusak, misalnya terpotong, tidak dibongkarnya dan dinilai bersih; pembaca PDF umumnya juga tidak dapat membukanya. Daemon yang kehilangan basis tanda tangan `main` juga tetap menjawab bersih; jumlah tanda tangannya diperiksa saat pemasangan ([penerapan.md](penerapan.md) bagian 13). Pemegang izin unggah dapat memperlambat antrean: sebuah berkas dapat memakai 45 detik per jalan sebelum ditahan, dan satu jalan paling lama 15 menit. Berkas yang ditolak tetap tersimpan di penyimpanan privat dan tidak pernah dilayani. Gambar logo tidak disandikan ulang: data tambahan di dalam berkasnya, misalnya nama pembuat gambar, ikut tersimpan. Admin yang mengunggah gambar yang salah mengubah kop semua surat sesudahnya; jejak audit mencatat siapa dan kapan, dan surat yang sudah terbit tidak ikut berubah. Jumlah logo tidak dibatasi: satu akun admin dapat menambah sampai 60 gambar per menit, masing-masing sampai 1 MiB, dan baris logo tidak dapat dihapus. Jejak audit menyebut akunnya, dan ekspor keluar tetap berjalan karena membaca gambarnya satu per satu.

### THR-012 Pindaian terbuka untuk umum

- **Aliran:** 6. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** bucket publik, tautan yang dapat diteruskan, atau kunci bucket yang bocor.
- **Mitigasi ([ADR-SSK-0015](adr/0015-penyimpanan-objek-privat.md)):** bucket privat khusus SSK; unduhan hanya lewat aplikasi dengan `no-store`; kunci objek acak. Alamat bertanda tangan dibuat dan dipakai di dalam proses, berlaku 60 detik, dan tidak pernah masuk jawaban atau log. Ada dua pasang kunci yang dibatasi ke satu bucket: pekerjaan latar hanya dapat membaca.
- **Celah:** bucketnya belum dibuat. Bahwa ia tidak punya alamat publik adalah setelan di penyedia yang tidak dapat diperiksa aplikasi; pemilik memeriksanya saat membuatnya (penerapan.md bagian 12).
- **Sisa risiko:** siapa pun yang memegang salah satu pasangan kunci dapat membaca semua pindaian, juga di luar aplikasi dan tanpa jejak audit di SSK. Pasangan yang hanya membaca ada di lingkungan setiap pekerjaan di layanan `jobs` dan `jobs-dedicated`, bukan hanya pemindai dan ekspor.

### THR-013 Templat menyisipkan skrip

- **Aliran:** 4. **Jenis:** peningkatan hak. **Risiko:** sedang.
- **Cara:** admin memasukkan HTML ke templat yang dibuka pejabat.
- **Mitigasi:** templat berupa blok terstruktur dengan placeholder tertutup; semua nilai di-escape; penerbit berbeda dari penyusun.

### THR-014 Mitra membaca wilayah lain

- **Aliran:** 8. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** mengganti ID jadwal, mengirim jalur wilayah sendiri, atau memanfaatkan pencocokan awalan yang salah.
- **Mitigasi:** jalur dibaca dari akses mitra di server, tidak pernah dari permintaan; pencocokan per ruas (ALG-008); di luar hak dijawab 404.
- **Bukti yang dituntut:** TST-042-2, TST-043-2, TST-044-2, uji matriks semua jenjang terhadap semua jenis target.

### THR-015 Data internal ikut keluar

- **Aliran:** 8. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** kolom baru di tabel agenda ikut terkirim ke mitra, atau akun mitra memanggil rute internal.
- **Mitigasi:** ringkasan luar ditulis di tabel sendiri dan dijawab rute sendiri ([ADR-SSK-0009](adr/0009-ringkasan-terpisah-untuk-mitra.md)); peran `mitra` tidak punya izin internal dan tidak dapat digabung (SOD-08, trigger).
- **Bukti yang dituntut:** TST-047-1, TST-047-2, dan uji bahwa bentuk `ExternalSchedule` tidak bertambah tanpa tinjauan.

### THR-016 Akun orang yang tidak menjabat lagi

- **Aliran:** 4, 8. **Jenis:** pemalsuan identitas. **Risiko:** sedang.
- **Cara:** ketua RT berganti tetapi akunnya tetap dipakai, atau satu akun dipakai bersama satu kantor desa.
- **Mitigasi:** tanggal akhir wajib dan diperiksa pada setiap permintaan; daftar yang akan berakhir dalam 30 hari; satu akun untuk satu orang.
- **Sisa risiko:** pergantian di tengah masa jabatan baru diketahui bila desa memberi tahu. SOP-006 meminta konfirmasi berkala.

### THR-017 Ringkasan mengungkap warga yang sakit

- **Aliran:** 1, 8. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** jadwal seperti penyelidikan kasus penyakit dibagikan ke satu RT, sehingga tetangga menebak siapa yang sakit.
- **Mitigasi:** judul luar tidak disalin dari judul internal; pejabat menyatakan ringkasan aman sebelum membagikan; layar memperingatkan saat targetnya hanya satu RT.
- **Sisa risiko:** penilaian tetap pada manusia. Panduan jenis kegiatan yang tidak boleh dibagikan ada di SOP-005 dan perlu disahkan (OD-13).

### THR-018 Jadwal diteruskan ke luar penerima

- **Aliran:** 8. **Jenis:** pengungkapan informasi. **Risiko:** rendah.
- **Cara:** tangkapan layar jadwal diteruskan ke grup percakapan warga.
- **Mitigasi:** isi ringkasan dirancang seolah akan dibaca umum: tanpa nama petugas, nomor telepon pribadi, atau rute kendaraan.
- **Sisa risiko:** diterima. Penerusan justru sering menjadi tujuan pemberitahuan.

### THR-019 Rahasia penanda tangan bocor

- **Aliran:** 9. **Jenis:** pemalsuan identitas. **Risiko:** tinggi.
- **Cara:** OTP atau passphrase tercatat di log, jejak audit, laporan galat, atau cadangan.
- **Mitigasi:** OTP diutamakan karena sekali pakai; rahasia hanya di memori satu permintaan; rute tidak mencatat isi; galat dicatat sebagai kode.
- **Bukti yang dituntut:** TST-056-1, TST-056-2, dan pencarian nilai uji di log, audit, outbox, serta cadangan.

### THR-020 Menandatangani isi yang lain

- **Aliran:** 6, 9. **Jenis:** pengubahan data. **Risiko:** tinggi.
- **Cara:** berkas di penyimpanan ditukar antara pratinjau dan tanda tangan, atau orang lain menandatangani dengan sertifikatnya sendiri.
- **Mitigasi:** sidik jari dihitung ulang tepat sebelum dikirim dan dicocokkan dengan yang dilihat pejabat; hasil diverifikasi; nama pada sertifikat dicocokkan dengan pejabat.
- **Sisa risiko:** kesamaan nama. Nomor seri sertifikat disimpan untuk penelusuran.

### THR-021 Halaman keaslian membocorkan data

- **Aliran:** 10. **Jenis:** pengungkapan informasi. **Risiko:** sedang.
- **Cara:** menebak kode untuk mengumpulkan daftar perjalanan pegawai.
- **Mitigasi:** kode 128 bit acak; lima isian tanpa nama pelaksana dan tujuan; pembatasan laju; jawaban sama untuk kode salah dan kode yang tidak ada; tidak diindeks mesin pencari.

### THR-022 Naskah ganda atau hilang di antara dua sistem

- **Aliran:** 11. **Jenis:** pengubahan data. **Risiko:** sedang.
- **Cara:** pengiriman diulang setelah jawaban hilang, atau operator lupa mencatat nomor.
- **Mitigasi:** kunci korelasi tetap; keadaan `unknown` tidak dikirim ulang tanpa pencarian; nomor unik; antrean yang menua menjadi tugas.
- **Sisa risiko:** salah ketik nomor pada jalur manual. Auditor mencocokkan kedua daftar secara berkala.

### THR-023 Kredensial aplikasi disalahgunakan

- **Aliran:** 9, 11. **Jenis:** pemalsuan identitas. **Risiko:** tinggi.
- **Cara:** kredensial Esign Client Service atau SRIKANDI dicuri dari server atau repo.
- **Mitigasi:** disimpan sebagai secret server; layanan hanya dapat dicapai dari jaringan daerah; kredensial pengembangan dan produksi dipisah; pemindai rahasia di CI.
- **Sisa risiko:** kredensial aplikasi saja tidak cukup untuk menandatangani, karena OTP atau passphrase pejabat tetap dibutuhkan.

### THR-024 Isian palsu atau banjir lewat kode QR

- **Aliran:** 13. **Jenis:** pemalsuan dan penolakan layanan. **Risiko:** sedang.
- **Cara:** foto poster QR disebar, lalu orang di luar kantor mengisi buku tamu berulang atau dengan nama palsu.
- **Mitigasi:** kata sandi titik yang dapat diaktifkan; jam pengisian mandiri; pembatasan laju per titik dan per alamat jaringan; tombol Ganti QR yang langsung mematikan kode lama; petugas dapat membatalkan isian beralasan; saluran QR selalu terlihat di daftar.
- **Sisa risiko:** tanpa kata sandi, siapa pun yang memegang foto QR dapat mengisi selama jam buka. Admin memilih sendiri risiko itu per titik.
- **Bukti yang dituntut:** TST-067-2, TST-073-2.

### THR-025 Kata sandi titik ditebak atau bocor

- **Aliran:** 4, 13. **Jenis:** pemalsuan identitas. **Risiko:** sedang.
- **Cara:** kata sandi pendek ditebak berulang, atau dibaca dari log dan jawaban API.
- **Mitigasi:** hash argon2id; tidak pernah dikembalikan API, ditulis ke log, atau ditampilkan ulang di layar; batas percobaan per titik dan per alamat jaringan; jawaban salah tidak menyebut sisa percobaan; mengganti atau mematikan kata sandi mengakhiri sesi tamu yang terbuka; pengaturannya perlu verifikasi ulang.
- **Bukti yang dituntut:** TST-068-1, TST-068-2.

### THR-026 Nomor HP dan tanda tangan tamu terbuka lebih dari perlu

- **Aliran:** 1, 3, 7, 12. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** nomor HP utuh di daftar, cetakan, ekspor, atau pemberitahuan; gambar tanda tangan pada alamat publik; ekspor massal untuk keperluan lain.
- **Mitigasi:** nomor disamarkan di server pada setiap daftar dan rekap; nomor utuh dan tanda tangan hanya lewat operasi kontak dengan izin sendiri dan dicatat di jejak audit; tanda tangan di bucket privat dengan alamat berumur singkat; ekspor perlu verifikasi ulang dan bawaannya tanpa kontak; peristiwa hanya berisi ID.
- **Bukti yang dituntut:** TST-072-1, TST-072-2, TST-071-2, TST-069-1.

### THR-027 Tamu membaca isian tamu lain atau daftar pegawai

- **Aliran:** 13. **Jenis:** pengungkapan informasi. **Risiko:** sedang.
- **Cara:** mengganti ID pada alamat pulang mandiri, atau membaca daftar pegawai dari formulir.
- **Mitigasi:** sesi tamu terikat pada satu titik dan versi QR; pulang mandiri hanya untuk kunjungan yang dibuat sesi yang sama; ID lain dijawab 404; formulir hanya memuat nama unit, tidak memuat nama pegawai; peran tamu tidak pernah digabung dengan peran lain (SOD-10) dan hanya mengenal rute `/guest/`.
- **Bukti yang dituntut:** TST-067-1, uji akses silang rute `/guest/`.

### THR-028 Foto tamu bocor atau disalahgunakan

- **Aliran:** 1, 3, 7, 12, 13. **Jenis:** pengungkapan informasi dan penyalahgunaan data. **Risiko:** tinggi.
- **Cara:** (a) pegawai yang dituju atau petugas memotret layar foto lalu menyebarkannya; (b) foto muncul di daftar, rekap, cetakan, ekspor, pemberitahuan, atau log; (c) bucket foto terbuka atau alamat fotonya ditebak atau diteruskan; (d) foto orang lain ikut terpotret, misalnya pendamping, anak di bawah umur, atau orang di belakang tamu, atau tamu mengirim foto orang lain lewat QR; (e) foto dipakai di luar buku tamu, termasuk pengenalan atau pencocokan wajah (penyimpangan tujuan); (f) foto tetap tersimpan lama sesudah kunjungannya tidak berguna.
- **Mitigasi:** foto hanya lewat operasi sendiri dengan izin `ssk.guest_photos.read` bagi petugas titiknya, auditor, dan pegawai yang dituju (pejabat unit dan admin tidak); setiap pembukaan dicatat di jejak audit dengan pembuka dan waktunya; bucket privat dengan kunci acak dan alamat berumur singkat yang hanya untuk peminta; tidak ada foto di daftar (hanya penanda Ada foto), rekap, cetakan bawaan, ekspor, isi peristiwa, atau log; petugas diminta memotret tamu saja, dan pemberitahuan privasi menyebut siapa yang melihat foto; sistem tidak punya kolom templat atau vektor wajah dan tidak menjalankan pengenalan atau pencocokan wajah, jadi foto tidak diproses untuk identifikasi unik; foto dihapus lebih dulu daripada data kunjungan lain (RET-FOTO-TAMU); foto tidak dikoreksi, yang salah orang berarti kunjungan dibatalkan dan dicatat ulang.
- **Sisa risiko:** pegawai yang berhak dapat memotret layarnya sendiri, dan tidak ada kontrol teknis yang menghentikannya; yang ada hanya pencatatan siapa membuka. Foto tamu QR tidak dapat dipastikan foto tamu itu sendiri tanpa petugas. Jumlah hari penyimpanan belum ditetapkan, sehingga selama itu foto belum terhapus otomatis.
- **Bukti yang dituntut:** TST-074-3, TST-075-1, TST-075-2, TST-075-3, TST-076-1, uji bucket tidak dapat dibaca tanpa alamat bertanda tangan, dan pencarian di log, audit, outbox, dan cadangan bahwa tidak ada isi foto.

### THR-029 Teks yang tampil lain dari isinya

- **Aliran:** 1, 2, 3, 4. **Jenis:** pengubahan data. **Risiko:** sedang.
- **Cara:** (a) pengatur arah tulisan membuat judul atau uraian ST terbaca lain di layar pejabat daripada yang tersimpan; (b) karakter lebar nol atau huruf dalam dua bentuk membuat dua kode atau dua nama tampak sama padahal berbeda, sehingga pemeriksaan kembar dan pencarian meleset; (c) karakter yang tidak dapat disimpan database menggagalkan permintaan dengan galat server, bukan dengan penolakan yang dapat diperbaiki.
- **Mitigasi:** ALG-013 di satu tempat untuk semua tulis, semua kata kunci, dan rencana bootstrap; pengujian membaca kontrak, jadi rute atau isian baru ikut diperiksa. Teks yang ditempel dibersihkan di depan penulisnya, dan server tetap menolak karakter yang sama.
- **Sisa risiko:** huruf aksara lain yang bentuknya mirip huruf Latin diterima, karena nama dan istilah asing sah. Karakter tak terlihat di luar daftar standar, misalnya U+00AD, U+2060, dan U+200E, juga masih diterima. Penyambung U+200D diterima di antara dua emoji mana pun; bila keduanya tidak punya gabungan, teksnya tampak sama dengan yang tanpa penyambung. Nama pegawai dan nama kantor berasal dari layar platform dan tidak melewati pemeriksaan ini.
- **Bukti yang dituntut:** TST-081-1, TST-081-2, TST-081-7, TST-081-8, TST-081-9.

## Ditangani fondasi

Pencurian sesi, percobaan kata sandi, CSRF, pembatasan laju, dan rahasia di log ditangani modul `identity_access` dan `logging`. SSK wajib memakai lapisan itu dan tidak membuat sendiri. Buktinya mengikuti gerbang `apps/cms`.

## Pemeriksaan kedua, setelah kontrak dan prototipe

Dilakukan 15 Desember 2026 oleh penyusun yang sama, jadi **bukan tinjauan independen**.

| Pemeriksaan                                            | Hasil                                                                  |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| Setiap operasi punya satu izin                         | Ya, diperiksa otomatis                                                 |
| Setiap tulis punya `Idempotency-Key`                   | Ya, diperiksa otomatis                                                 |
| Operasi berisiko perlu verifikasi ulang                | Pejabat, penerbitan alur, penerbitan templat, pencabutan               |
| Angka biaya di luar operasi biaya                      | Tidak ada                                                              |
| NIP penuh di jawaban JSON                              | Tidak ada; hanya pada cetakan                                          |
| Data di peristiwa                                      | Hanya ID dan kode                                                      |
| Izin mitra hanya pada rute `/external`, dan sebaliknya | Ya, diperiksa otomatis                                                 |
| Operasi tanpa akun                                     | Satu, hanya baca, di bawah `/public/`; diperiksa otomatis              |
| Izin tamu hanya pada rute `/guest/`, dan sebaliknya    | Ya, diperiksa otomatis; rute ini memakai sesi tamu, bukan sesi pegawai |

Tinjauan oleh orang lain adalah syarat Gerbang 9.

## Changelog

### 2026-12-25 - v0.3.20

- THR-002: sisa risiko folder `.partial` menyebut proses yang kehabisan memori (REQ-036, #314).

### 2026-12-25 - v0.3.19

- THR-002: ekspor yang gagal atau dihentikan menghapus foldernya, dengan bukti TST-036-5 dan TST-036-6; sisa risikonya ditulis (REQ-036, #312).

### 2026-12-24 - v0.3.18

- THR-001: cakupan agenda seorang kepala unit mengikuti register pejabat selama masa jabatannya, dengan bukti TST-003-3 dan TST-003-4; sisa risikonya ditulis (OD-31, #292).

### 2026-12-24 - v0.3.17

- THR-011: siapa yang dapat menulis status ditandatangani pada dokumen dan ST, dan batas peran pemindai pada ST (REQ-027, #288).

### 2026-12-24 - v0.3.16

- THR-029 baru: karakter tak terlihat dan huruf dalam dua bentuk pada teks isian, dengan mitigasi ALG-013 dan sisa risikonya (REQ-081, #276).

### 2026-12-23 - v0.3.15

- THR-011: logo kop sebagai unggahan kedua: apa yang diterima, mengapa SVG ditolak, dan sisa risikonya (REQ-080, #251).

### 2026-12-23 - v0.3.14

- THR-006: kode di luar daftar bersama ditolak API dan database, dengan bukti TST-079-2, TST-079-3, dan TST-079-5; sisa risikonya ditulis (REQ-079, #260).
- THR-002: akun yang tercetak pada SPD berasal dari daftar, jadi angka tidak dapat diketik di sana.

### 2026-12-23 - v0.3.13

- THR-003: sisa risiko menyebut penetapan diri sendiri dan menunjuk OD-29. Kodenya tidak berubah.

### 2026-12-22 - v0.3.12

- THR-001: cakupan unit dan lembaga mengikuti masa kerja yang mencakup hari ini, dengan bukti TST-033-3; sisa risikonya, yaitu akses yang tidak berasal dari unit, ditulis (#254).
- THR-002: sisa risiko baru, admin lembaga mengetahui hari pegawainya pindah atau berhenti (#254).

### 2026-12-22 - v0.3.11

- THR-002: siapa membaca dan menulis jabatan pegawai, dengan bukti TST-078-4 dan TST-078-7.
- THR-006: tingkat biaya yang dicatat terlalu tinggi, mitigasi, dan sisa risikonya (REQ-078, #249).

### 2026-12-22 - v0.3.10

- THR-002: akun yang dibebani tercetak pada SPD tanpa jumlah uang (#250); bukti TST-034-4 ditambahkan.

### 2026-12-22 - v0.3.9

- THR-008: kewajiban faktor kedua bagi pejabat dan admin lembaga ditegakkan kode (REQ-077). Sisa risikonya kini akun yang dipinjamkan bersama perangkatnya, dan akun operator surat (diterima pemilik).

### 2026-12-22 - v0.3.8

- THR-008: pemilik memutuskan cara menegakkan MFA bagi pejabat dan admin lembaga, dan menerima akun operator tanpa verifikasi ulang sebagai risiko (22 Desember 2026).
- THR-011: batas umur tanda tangan pemindai 7 hari (OD-26); celahnya tinggal pemasangan `clamd`.

### 2026-12-22 - v0.3.7

- THR-008: sisa risiko ditulis menurut keadaan kode. Kewajiban MFA bagi pejabat dan admin lembaga belum ditegakkan, dan verifikasi ulang yang disebut untuk akun operator tidak ada.

### 2026-12-22 - v0.3.6

- THR-012: mitigasi ditulis menurut adaptor bucket (ADR-SSK-0015): alamat bertanda tangan tidak keluar dari proses, dan dua pasang kunci. Celah dan sisa risikonya ditulis.

### 2026-12-22 - v0.3.5

- THR-011: adaptor `clamd` dan pengurungan daemonnya, tanpa jalan keluar (ADR-SSK-0008). Celahnya tinggal pemasangan dan batas umur tanda tangan; sisa risikonya ditulis, termasuk aliran PDF yang rusak dan berkas yang lama diperiksa.

### 2026-12-22 - v0.3.4

- THR-002: folder ekspor keluar memuat biaya dan NIP lengkap (OD-27, ADR-SSK-0016). Mitigasi: peran basis data sendiri yang dibuka untuk satu ekspor, operator tercatat, hak pekerja dipersempit. Sisa risiko ditulis.

### 2026-12-18 - v0.3.2

- THR-003, THR-004, THR-005, THR-007, THR-008: mitigasi yang dijalankan server keputusan (S1/16), dengan bukti uji.

### 2026-12-18 - v0.3.1

- THR-002: cuplikan putaran tersamar; NIP lengkap dan biaya dipisah dengan izin baca sendiri (S1/15).

### 2026-12-17 - v0.3.0

- THR-028 untuk foto tamu: pengungkapan lewat tangkapan layar, foto di daftar atau ekspor, bucket terbuka, orang lain ikut terpotret, penyimpangan tujuan ke pengenalan wajah, dan penyimpanan terlalu lama. Aliran 1, 3, 7, 12, 13.
- Sisa risiko akun dipinjamkan disesuaikan dengan OD-11: MFA wajib bagi pejabat dan admin lembaga, tidak bagi operator surat.

### 2026-12-15 - v0.2.0

- Aliran 12 dan 13 serta THR-024 sampai THR-027 untuk buku tamu dan pengisian lewat kode QR.

### 2026-12-15 - v0.1.0

- Versi awal dengan 23 ancaman.
