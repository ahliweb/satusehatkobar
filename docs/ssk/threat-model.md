# Model ancaman

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 3: model ancaman slice S1, E1, dan E2, diperiksa ulang setelah kontrak API tersedia.`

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
```

Diagram menunjukkan sebelas aliran yang diperiksa; setiap ancaman di bawah menyebut aliran tempatnya muncul.

## Ancaman

Nilai risiko adalah penilaian perancang (kemungkinan x dampak), bukan hasil pengukuran.

### THR-001 Membaca data unit lain

- **Aliran:** 1, 5. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** mengganti ID pada alamat ST, atau daftar yang lupa menyaring unit.
- **Mitigasi:** cakupan dihitung server; RLS `FORCE` per tenant; di luar cakupan dijawab 404, bukan 403, agar keberadaan ST tidak terungkap.
- **Bukti yang dituntut:** TST-033-1, TST-033-2, uji akses silang setiap rute.

### THR-002 Data pribadi terbuka lebih dari perlu

- **Aliran:** 1, 2, 3. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** NIP penuh di hasil pencarian, angka biaya di layar operator, nama di log.
- **Mitigasi:** NIP disamarkan di server; biaya berada di operasi terpisah dengan izin sendiri; payload peristiwa hanya berisi ID.
- **Bukti yang dituntut:** TST-034-1, TST-035-1, TST-036-2.

### THR-003 Keputusan oleh orang yang tidak menjabat

- **Aliran:** 2, 4. **Jenis:** pemalsuan identitas. **Risiko:** tinggi.
- **Cara:** peran lama belum dicabut, masa Plt sudah lewat, atau admin menunjuk dirinya sendiri.
- **Mitigasi:** wewenang dibaca dari register pejabat pada saat keputusan; penetapan pejabat perlu verifikasi ulang, nomor keputusan, dan diaudit.
- **Sisa risiko:** admin lembaga masih dapat menetapkan pejabat palsu. Tinjauan register berkala oleh auditor diusulkan di [proses-dan-sop.md](proses-dan-sop.md).

### THR-004 Menyetujui perjalanan sendiri

- **Aliran:** 2. **Jenis:** peningkatan hak. **Risiko:** tinggi.
- **Cara:** kepala unit menjadi pelaksana, atau satu orang memegang dua jabatan.
- **Mitigasi:** tiga larangan (SOD-01, SOD-02, SOD-03) ditegakkan trigger database, bukan hanya layar.
- **Sisa risiko:** unit kecil mungkin kehabisan pejabat. Jalan keluarnya OD-06, bukan pengecualian diam-diam.

### THR-005 Isi berubah setelah dilihat

- **Aliran:** 2, 3. **Jenis:** pengubahan data. **Risiko:** tinggi.
- **Cara:** pemohon mengajukan ulang saat pejabat sedang membaca; dokumen diubah setelah terbit.
- **Mitigasi:** keputusan menyertakan SHA-256 isi yang dilihat; putaran dan dokumen terbit tidak dapat diubah.
- **Bukti yang dituntut:** TST-011-2, TST-025-2.

### THR-006 Biaya dimanipulasi atau ganda

- **Aliran:** 1. **Jenis:** pengubahan data. **Risiko:** tinggi.
- **Cara:** total kiriman klien dipercaya; satu pegawai pada dua perjalanan berbiaya di tanggal sama.
- **Mitigasi:** jumlah dihitung database; bentrok diperiksa di dalam transaksi pengajuan dengan kunci per pegawai.
- **Sisa risiko:** perjalanan yang dibuat di luar SSK tidak terlihat.

### THR-007 Alur dilonggarkan lewat konfigurasi

- **Aliran:** 4. **Jenis:** peningkatan hak. **Risiko:** tinggi.
- **Cara:** admin menerbitkan kebijakan tanpa pejabat akhir, atau mengganti alur ST yang berjalan.
- **Mitigasi:** kebijakan tanpa langkah akhir tak bersyarat tidak dapat diterbitkan; penerbit berbeda dari penyusun; ST berjalan memakai versi lama.

### THR-008 Menyangkal keputusan

- **Aliran:** 2, 3. **Jenis:** penyangkalan. **Risiko:** sedang.
- **Cara:** pejabat mengatakan tidak pernah menolak atau mencabut.
- **Mitigasi:** buku keputusan hanya tambah, memuat jabatan, kapasitas, alasan, waktu, dan sidik jari isi; aplikasi tidak punya hak UPDATE atau DELETE.
- **Sisa risiko:** akun yang dipinjamkan. Diatasi kebijakan dan MFA untuk pejabat (OD-11).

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
- **Mitigasi:** tipe diperiksa dari isi; batas 10 MB sebelum dibaca penuh; tidak dapat diunduh sebelum pemindaian bersih; disajikan sebagai lampiran.
- **Celah:** platform belum memiliki pemindai. Rancangannya di [ADR-SSK-0008](adr/0008-pemindaian-pindaian.md).

### THR-012 Pindaian terbuka untuk umum

- **Aliran:** 6. **Jenis:** pengungkapan informasi. **Risiko:** tinggi.
- **Cara:** bucket publik atau tautan yang dapat diteruskan.
- **Mitigasi:** bucket privat; unduhan hanya lewat aplikasi dengan `no-store`; kunci objek acak; pemeriksaan bucket sebelum rilis.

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

## Ditangani fondasi

Pencurian sesi, percobaan kata sandi, CSRF, pembatasan laju, dan rahasia di log ditangani modul `identity_access` dan `logging`. SSK wajib memakai lapisan itu dan tidak membuat sendiri. Buktinya mengikuti gerbang `apps/cms`.

## Pemeriksaan kedua, setelah kontrak dan prototipe

Dilakukan 15 Desember 2026 oleh penyusun yang sama, jadi **bukan tinjauan independen**.

| Pemeriksaan | Hasil |
| --- | --- |
| Setiap operasi punya satu izin | Ya, diperiksa otomatis |
| Setiap tulis punya `Idempotency-Key` | Ya, diperiksa otomatis |
| Operasi berisiko perlu verifikasi ulang | Pejabat, penerbitan alur, penerbitan templat, pencabutan |
| Angka biaya di luar operasi biaya | Tidak ada |
| NIP penuh di jawaban JSON | Tidak ada; hanya pada cetakan |
| Data di peristiwa | Hanya ID dan kode |
| Izin mitra hanya pada rute `/external`, dan sebaliknya | Ya, diperiksa otomatis |
| Operasi tanpa akun | Satu, hanya baca, di bawah `/public/`; diperiksa otomatis |

Tinjauan oleh orang lain adalah syarat Gerbang 9.

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal dengan 23 ancaman.
