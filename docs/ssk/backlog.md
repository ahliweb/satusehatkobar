# Backlog

## Metadata

- Version: `v0.3.24`
- Last updated: `2026-12-25`
- Changeset: `Fase S1: ekspor lima tahun data yang kehabisan memori (#314). Sebelumnya: Fase S1: ekspor yang dihentikan dan meninggalkan folder rahasia (#312). Sebelumnya: Fase S1: bacaan yang menjadi lambat saat datanya bertambah (#307, #308). Sebelumnya: Fase S1: layar yang menyatakan hal yang tidak benar pada saat itu (#301). Sebelumnya: Fase S1: surat dari ST berbiaya dengan dua pelaksana atau lebih yang tidak dapat terbit (#299). Sebelumnya: Fase S1: unit di formulir agenda dan ST yang pasti ditolak (#296). Sebelumnya: Fase S1: tindakan agenda yang ditawarkan lalu ditolak (#294). Sebelumnya: Fase S1: Plt atau Plh yang tidak melihat agenda unit yang ia pimpin (#292). Sebelumnya: Fase S1: hasil pemeriksaan pindaian yang tidak sampai ke operator surat (#290). Sebelumnya: Fase S1: ST yang tidak pernah berstatus Ditandatangani (#288). Sebelumnya: Fase S1: pemegang, alasan, dan pembuat ST di layarnya (#287). Sebelumnya: Fase S1: Beranda yang hanya menampilkan langkah persetujuan (#283). Sebelumnya: Fase S1: ST yang lebih lama dari agendanya (#281). Sebelumnya: Fase S1: alasan yang tidak dapat dibaca lagi (#279). Sebelumnya: Fase S1: baris baru yang hilang di layar (#277). Sebelumnya: Fase S1: karakter tak terlihat di isian teks (#276). Sebelumnya: Fase S1: fokus papan ketik dan isian yang hilang (#272). Sebelumnya: Fase S1: S1/29 memenuhi REQ-080 (#251). Sebelumnya: Fase S1: pesan yang tidak sampai ke pengguna (#266). Sebelumnya: Fase S1: susunan formulir menurut rancangan (#265). Sebelumnya: Fase S1: dua isu dari keputusan pemilik 23 Desember 2026 (#260, #261). Sebelumnya: Fase S1: dua isu susulan isian pegawai (#253, #254). Sebelumnya: Fase S1: tiga isu susulan dokumen (#249, #250, #251). Sebelumnya: Irisan I pada fase S1: faktor kedua pejabat dan admin lembaga (REQ-077, OD-11). Sebelumnya: Irisan U dan W memuat foto tamu (REQ-074 sampai REQ-076, keputusan pemilik 2026-12-17). Sebelumnya: fase T1 buku tamu sebagai usulan, ditambah tabel tarif bertanggal setelah S1 (OD-05, #152).`

Judul mengikuti `[Fase/SEQ] jenis: ringkasan`. Ukuran hanya S atau M. Issue dibuat setelah pemilik menyetujui daftar ini. Pemilik menyetujui fase K pada 15 Desember 2026, dan issue-nya sudah dibuat. Fase K dapat dimulai sekarang; fase S1 menunggu [Gerbang 9](gerbang-9.md).

## Fase K: sebelum Gerbang 9

| Judul | Issue | Ukuran | Bergantung pada |
| --- | --- | --- | --- |
| `[K/01] riset: ukur proses ST manual selama satu bulan` | #146 | M | - |
| `[K/02] riset: uji prototipe dengan 5 sampai 8 pegawai` | #147 | M | - |
| `[K/03] tugas: selesaikan OD-01 tentang SRIKANDI dan nomor surat` | #148 | S | - |
| `[K/04] tugas: kumpulkan jadwal retensi dan baca perbup standar harga satuan` | #149 | S | - |
| `[K/05] tugas: selesaikan OD-02 sampai OD-06, OD-08, OD-10, OD-14, OD-15, OD-16` | #150 | M | K/04 |
| `[K/06] tugas: nonaktifkan modul template yang tidak dipakai per tenant` | #151, selesai lewat PR #158 | M | - |
| `[K/07] tugas: perbarui spesifikasi dari hasil uji dan keputusan` | #152 | M | K/02, K/05 |
| `[K/08] tugas: tinjauan Gerbang 9 oleh orang selain penyusun` | #153 | S | K/07 |
| `[K/09] tugas: minta naskah peraturan pembentukan UPTD farmasi dan laboratorium` | #154 | S | - |
| `[K/10] tugas: kumpulkan daftar desa per puskesmas, pustu, dan poskesdes` | #155 | S | - |
| `[K/11] tugas: minta pendapat tertulis tentang Perbup 7/2025 Pasal 17 (OD-17)` | #156 | S | - |
| `[K/12] tugas: pastikan pemakaian SRIKANDI dan Esign Client Service di daerah` | #157 | S | - |

## Fase S1: setelah Gerbang 9

Setiap irisan dikerjakan berurutan: layar terhadap mock (11.1), server dan database (11.2), lalu penyatuan (11.3).

| Irisan | Kebutuhan | Issue | Ukuran | Bergantung pada |
| --- | --- | --- | --- | --- |
| A. Kerangka modul | REQ-033, REQ-036 | S1/01 kerangka modul `ssk`, izin, uji RLS | M | K/08 |
| B. Data induk dan hierarki | REQ-030, REQ-031, REQ-038, REQ-039 | S1/02 layar, S1/03 server, S1/04 penyatuan | M, M, S | A |
| C. Alur dan templat | REQ-029, REQ-032 | S1/05 layar, S1/06 server, S1/07 penyatuan | M, M, S | B |
| D. Agenda | REQ-001 sampai REQ-004 | S1/08 layar, S1/09 server, S1/10 penyatuan | M, M, S | B |
| E. Draf ST dan biaya | REQ-005 sampai REQ-010, REQ-034, REQ-035, REQ-051 | S1/11 layar, S1/12 server, S1/13 penyatuan | M, M, S | D |
| F. Pengajuan dan persetujuan | REQ-011 sampai REQ-022, REQ-040 | S1/14 layar, S1/15 pengajuan, S1/16 keputusan, S1/17 penyatuan | M, M, M, S | C, E |
| G. Dokumen | REQ-023 sampai REQ-028, REQ-049, REQ-050 | S1/18 layar, S1/19 penerbitan, S1/20 unggahan dan penyimpanan PDF, S1/21 pemindaian berkas, S1/22 penyatuan | M, M, M, M, S | F |
| H. Kesiapan | REQ-037, NFR | S1/23 uji beban, S1/24 ekspor keluar, S1/25 metrik dan peringatan, S1/26 runbook | M, M, S, S | G |
| I. Faktor kedua pejabat dan admin lembaga | REQ-077 | Tanpa nomor S1: keputusan pemilik 2026-12-22 atas OD-11, dari temuan #152 | S | A, F |
| Susulan dokumen, dari pemeriksaan cetakan | REQ-007, REQ-034, REQ-049, REQ-080 | S1/27 isian pangkat, jabatan, dan tingkat biaya (#249), S1/28 susunan cetak menurut Lampiran I (#250), S1/29 logo pada kop surat (#251) | M, M, M | G |
| Susulan isian pegawai, dari pemeriksaan #249 | REQ-007, REQ-033, REQ-037, REQ-078 | S1/30 judul tabel di layar sempit (#253), S1/31 unit pegawai menurut masa kerja hari ini (#254) | S, M | S1/27 |
| Susulan keputusan pemilik 2026-12-23 | OD-05, OD-28 | S1/32 daftar bersama sumber dana dan kode rekening (#260), S1/33 peringatan data pegawai yang belum dicatat (#261) | M, S | E, S1/27 |
| Susulan layar, dari pemeriksaan #261 | NFR-05, REQ-037 | S1/34 susunan formulir, tombol, dan dialog (#265) | M | S1/33 |
| Susulan layar, dari peninjauan #265 | REQ-007, REQ-011, NFR-05 | S1/35 pesan yang tidak sampai ke pengguna (#266) | M | S1/32, S1/34 |
| Susulan layar, dari pemeriksaan papan ketik | NFR-05, REQ-001, REQ-007, REQ-038, REQ-039 | S1/36 fokus papan ketik dan isian yang hilang (#272) | M | S1/29, S1/35 |
| Susulan validasi masukan, dari standar internal | REQ-081 | S1/37 karakter kendali dan karakter tak terlihat di isian teks (#276) | M | S1/36 |
| Susulan layar baca | REQ-081 | S1/38 baris baru di uraian tugas, keterangan, dan alasan hilang di layar (#277) | S | S1/37 |
| Susulan layar baca | REQ-002, REQ-004, REQ-031 | S1/39 alasan mengembalikan dan membatalkan agenda, serta mengakhiri masa jabatan, tidak dapat dibaca lagi (#279) | S | S1/38 |
| Susulan layar baca | REQ-005 | S1/40 ST yang lebih lama dari agendanya tidak diperingatkan, dan tanggal agendanya tidak tampil (#281) | S | S1/39 |
| Susulan Beranda | REQ-022, REQ-082 | S1/41 Beranda hanya menampilkan langkah persetujuan (#283) | M | S1/40 |
| Susulan layar ST | REQ-013 | S1/42 layar ST belum menjawab siapa yang memegangnya, mengapa dikembalikan, dan siapa yang boleh mengubahnya (#287) | M | S1/41 |
| Susulan pemindaian | REQ-027 | S1/43 ST tidak pernah berstatus Ditandatangani walaupun pindaiannya sudah lolos (#288) | M | S1/42 |
| Susulan pemindaian | REQ-027 | S1/44 hasil pemeriksaan pindaian tidak sampai ke operator surat (#290) | M | S1/43 |
| Susulan agenda | REQ-002, REQ-003, REQ-004 | S1/45 Plt atau Plh dari unit lain tidak melihat agenda unit yang ia pimpin (#292) | M | S1/44 |
| Susulan agenda | REQ-002, REQ-004, REQ-005 | S1/46 layar agenda menawarkan tindakan yang pasti ditolak server (#294) | M | S1/45 |
| Susulan agenda | REQ-001, REQ-005, REQ-006 | S1/47 formulir agenda dan ST memuat unit yang pasti ditolak server (#296) | M | S1/46 |
| Susulan penerbitan surat | REQ-023, REQ-024, REQ-026 | S1/48 surat dari ST berbiaya dengan dua pelaksana atau lebih tidak dapat terbit (#299) | S | S1/19 |
| Susulan layar | REQ-002, REQ-009, REQ-010, REQ-014, REQ-026 | S1/49 layar yang menyatakan hal yang tidak benar pada saat itu (#301) | S | S1/48 |
| Susulan kecepatan | NFR-01, REQ-007, REQ-021, REQ-078 | S1/50 antrean persetujuan dan pencarian pegawai yang lambat pada satu tahun data (#307) | M | S1/23 |
| Susulan kecepatan | NFR-01, REQ-013, REQ-021, REQ-033 | S1/51 layar pejabat yang melambat, dan daftar yang terpotong, sesudah bertahun-tahun (#308) | M | S1/50 |
| Susulan ekspor keluar | REQ-034, REQ-035, REQ-036 | S1/52 ekspor yang dihentikan dan meninggalkan folder rahasia (#312), S1/53 ekspor lima tahun data yang kehabisan memori (#314) | S, S | S1/24 |

## Fase E1: setelah Gerbang 9 slice E1

| Irisan | Kebutuhan | Issue | Ukuran | Bergantung pada |
| --- | --- | --- | --- | --- |
| I. Keputusan dan uji | - | E1/01 OD-13 dan daftar kegiatan yang tidak dibagikan, E1/02 uji UXT-007 dan UXT-008 | S, M | - |
| J. Akun dan wilayah | REQ-043, REQ-046, REQ-047 | E1/03 RW dan RT, E1/04 akses mitra dan SOD-08, E1/05 kerangka layar mitra | M, M, M | B, I |
| K. Membagikan | REQ-041, REQ-048 | E1/06 layar, E1/07 server, E1/08 penyatuan | M, M, S | D, J |
| L. Membaca | REQ-042, REQ-044, REQ-045 | E1/09 jadwal dan tanda terima, E1/10 rekap, E1/11 uji matriks jenjang dan target | M, S, M | K |

## Fase E2: setelah Gerbang 9 slice E2

| Irisan | Kebutuhan | Issue | Ukuran | Bergantung pada |
| --- | --- | --- | --- | --- |
| M. Jalur naskah | REQ-052, REQ-059 | E2/01 jalur per lembaga dan pembekuannya | M | G |
| N. SRIKANDI manual | REQ-060, REQ-061, REQ-062 | E2/02 antrean dan paket, E2/03 pencatatan nomor | M, M | M, K/12 |
| O. Berkas PDF | REQ-053 | E2/04 pilih pustaka dan buat PDF, E2/05 uji banding dengan halaman cetak | M, S | M |
| P. TTE | REQ-054 sampai REQ-057 | E2/06 adaptor terhadap simulasi, E2/07 layar, E2/08 uji terhadap layanan pengembangan BSrE, E2/09 uji kebocoran rahasia | M, M, M, S | O, K/11, kredensial |
| Q. Keaslian | REQ-058 | E2/10 kode QR dan halaman keaslian | M | O |
| R. SRIKANDI otomatis | REQ-063 | E2/11 adaptor `api` | M | spesifikasi ANRI |

Irisan N tidak bergantung pada BSrE, sehingga dapat dirilis lebih dulu.

## Fase T1: buku tamu, setelah Gerbang 9 slice T1

Usulan; issue dibuat setelah pemilik menyetujuinya. Rancangan: [buku-tamu.md](buku-tamu.md).

| Irisan | Kebutuhan | Issue | Ukuran | Bergantung pada |
| --- | --- | --- | --- | --- |
| S. Keputusan dan uji | - | T1/01 OD-21 sampai OD-24, T1/02 uji UXT-011 dan UXT-012 | S, M | - |
| T. Titik dan pengaturan | REQ-064, REQ-068 | T1/03 layar titik, QR, dan kata sandi; T1/04 server; T1/05 penyatuan | M, M, S | A, B, S |
| U. Mencatat tamu | REQ-065, REQ-066, REQ-069, REQ-072, REQ-073, REQ-074 | T1/06 layar petugas, T1/07 server, T1/08 berkas tanda tangan dan foto, T1/09 penyatuan | M, M, S, S | T |
| V. Pengisian lewat QR | REQ-067, REQ-068 | T1/10 formulir tamu, T1/11 sesi tamu dan batas laju, T1/12 uji akses silang rute tamu | M, M, S | U |
| W. Yang dituju dan rekap | REQ-070, REQ-071, REQ-075, REQ-076 | T1/13 Beranda pegawai, pemberitahuan, dan buka foto, T1/14 rekap dan cetak, T1/15 ekspor; penghapusan foto lebih awal menunggu masa simpan | S, M, S | U |

## Pekerjaan setelah S1

Belum menjadi issue; dibuat setelah S1 berjalan dan bagian keuangan dinas memberi daftarnya.

| Pekerjaan | Sumber keputusan | Catatan |
| --- | --- | --- |
| Tabel tarif bertanggal: batas Lampiran I dan pembanding Lampiran II Perbup 12/2025, beserta pemeriksaan biaya terhadapnya | OD-05 | Pada S1 sumber dana dan kode rekening hanya daftar pilihan yang diisi admin, tanpa pemeriksaan tarif otomatis |

## Setiap issue memuat

Tujuan satu kalimat, REQ dan TST yang dipenuhi, kriteria penerimaan, yang tidak dikerjakan, dan ketergantungan. Skenario TST diambil apa adanya dari [katalog kebutuhan](katalog/kebutuhan.md).

## Changelog

### 2026-12-25 - v0.3.24

- Fase S1: S1/53 ekspor lima tahun data yang kehabisan memori, dan pemeriksaannya yang membaca disk secara acak (REQ-036, #314).

### 2026-12-25 - v0.3.23

- Fase S1: S1/52 ekspor yang dihentikan dan meninggalkan folder rahasia (REQ-034, REQ-035, REQ-036, #312).

### 2026-12-25 - v0.3.22

- Fase S1: S1/50 antrean persetujuan dan pencarian pegawai yang lambat pada satu tahun data (NFR-01, REQ-007, REQ-021, REQ-078, #307), dan S1/51 layar pejabat sesudah bertahun-tahun (NFR-01, REQ-013, REQ-021, REQ-033, #308).

### 2026-12-24 - v0.3.21

- Fase S1: S1/49 layar yang menyatakan hal yang tidak benar pada saat itu (REQ-002, REQ-009, REQ-010, REQ-014, REQ-026, #301).

### 2026-12-24 - v0.3.20

- Fase S1: S1/48 surat dari ST berbiaya dengan dua pelaksana atau lebih tidak dapat terbit (REQ-023, REQ-024, REQ-026, #299).

### 2026-12-24 - v0.3.19

- Fase S1: S1/47 formulir agenda dan ST memuat unit yang pasti ditolak server (REQ-001, REQ-005, REQ-006, #296).

### 2026-12-24 - v0.3.18

- Fase S1: S1/46 layar agenda menawarkan tindakan yang pasti ditolak server (REQ-002, REQ-004, REQ-005, #294).

### 2026-12-24 - v0.3.17

- Fase S1: S1/45 Plt atau Plh dari unit lain tidak melihat agenda unit yang ia pimpin (REQ-002, REQ-003, REQ-004, #292).

### 2026-12-24 - v0.3.16

- Fase S1: S1/44 hasil pemeriksaan pindaian tidak sampai ke operator surat (REQ-027, #290).

### 2026-12-24 - v0.3.15

- Fase S1: S1/43 ST tidak pernah berstatus Ditandatangani walaupun pindaiannya sudah lolos (REQ-027, #288).

### 2026-12-24 - v0.3.14

- Fase S1: S1/42 layar ST belum menjawab siapa yang memegangnya, mengapa dikembalikan, dan siapa yang boleh mengubahnya (REQ-013, #287).

### 2026-12-24 - v0.3.13

- Fase S1: S1/41, Beranda hanya menampilkan langkah persetujuan (#283). Ditemukan saat membandingkan layar S1 dengan prototipenya.

### 2026-12-24 - v0.3.12

- Fase S1: S1/40, ST yang lebih lama dari agendanya tidak diperingatkan dan tanggal agendanya tidak tampil (#281). Ditemukan saat membandingkan layar S1 dengan prototipenya.

### 2026-12-24 - v0.3.11

- Fase S1: S1/39, alasan mengembalikan dan membatalkan agenda, serta mengakhiri masa jabatan, tidak dapat dibaca lagi (#279). Ditemukan saat mengerjakan #277. Kontrak E1 punya celah yang sama pada pencabutan akses mitra (`Stakeholder` tidak memuat alasannya); diperbaiki saat E1 dikerjakan.

### 2026-12-24 - v0.3.10

- Fase S1: S1/38, baris baru di uraian tugas, keterangan, dan alasan hilang di layar (#277). Ditemukan saat mengerjakan #276.

### 2026-12-24 - v0.3.9

- Fase S1: S1/37, karakter kendali dan karakter tak terlihat di isian teks (#276). Ditemukan saat S1 dibandingkan dengan standar lintas-portofolio internal tentang validasi masukan (DL-190, DL-191).

### 2026-12-23 - v0.3.8

- Fase S1: S1/36, fokus papan ketik dan isian yang hilang (#272). Ditemukan saat layar SSK dijalankan dengan papan ketik saja.

### 2026-12-23 - v0.3.7

- Fase S1: baris susulan dokumen menyebut REQ-080, kebutuhan yang dipenuhi S1/29 (#251).

### 2026-12-23 - v0.3.6

- Fase S1: S1/35, pesan yang tidak sampai ke pengguna (#266): penolakan yang hilang, pesan di luar layar, dan perubahan yang belum disimpan. Ditemukan saat meninjau #265.

### 2026-12-23 - v0.3.5

- Fase S1: S1/34, susunan formulir, tombol, dan dialog SSK menurut rancangan (#265), dari pengukuran 32 keadaan layar saat memeriksa #261.

### 2026-12-23 - v0.3.4

- Fase S1: dua isu dari keputusan pemilik atas OD-05 dan OD-28 (#260, #261). Logo kop (OD-30) memakai S1/29 yang sudah ada.

### 2026-12-23 - v0.3.3

- Fase S1: dua isu susulan isian pegawai (#253, #254).

### 2026-12-22 - v0.3.2

- Fase S1: tiga isu susulan dokumen (#249, #250, #251).

### 2026-12-22 - v0.3.1

- Fase S1 mendapat irisan I: faktor kedua bagi pejabat dan admin lembaga (REQ-077), atas keputusan pemilik 2026-12-22 tentang cara menegakkan OD-11.

### 2026-12-17 - v0.3.0

- Irisan U dan W memuat foto tamu: REQ-074 pada irisan U (T1/08 berkas tanda tangan dan foto), REQ-075 dan REQ-076 pada irisan W. Ukuran tidak berubah.

### 2026-12-17 - v0.2.1

- Menggabungkan perubahan `main` dari #165: bagian "Pekerjaan setelah S1" mencatat tabel tarif bertanggal menurut OD-05 (#152).

### 2026-12-15 - v0.2.0

- Fase T1 buku tamu sebagai usulan.

### 2026-12-15 - v0.1.1

- Kolom Issue untuk fase K (#146 sampai #157); K/06 ditandai selesai lewat PR #158.

### 2026-12-15 - v0.1.0

- Versi awal.
