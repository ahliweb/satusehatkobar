# ADR-SSK-0014: Kode fitur sebelum Gerbang 9 dan pengguna sebelum Gerbang 15

- Status: Diterima
- Tanggal: 2026-12-17
- Pemutus: pemilik produk, lewat dialog pilihan baku

## Keadaan

Gerbang 9 belum lolos. Butir yang dapat diperiksa dengan perintah sudah lolos, tetapi butir yang memerlukan orang belum ada buktinya:

- uji usabilitas dengan pegawai (#147);
- pengukuran proses ST manual (#146);
- tinjauan oleh orang selain penyusun (#153);
- persetujuan DPIA oleh pengendali data dan bagian hukum;
- jawaban instansi atas surat Fase K (#149, #154 sampai #157), termasuk pendapat tertulis tentang Perbup 7/2025 Pasal 17 (OD-17) dan jadwal retensi arsip (OD-09).

Aturan repo sebelumnya: tidak ada kode fitur SSK sebelum Gerbang 9, dan produksi tidak dinyalakan sebelum Gerbang 15 serta latihan pemulihan cadangan luar-host berhasil.

## Keputusan

Pemilik memilih pada 17 Desember 2026:

1. **Kode fitur S1 dimulai sekarang**, walaupun Gerbang 9 belum lolos. Pekerjaan teknis berjalan menurut urutan S1/01 sampai S1/26 di [draf issue S1](../riset/s1-draf-issue.md), dengan ADR-SSK-0002 sampai 0013 sebagai dasar kerja walaupun statusnya masih Diusulkan.
2. **Gerbang 9 tetap tercatat belum lolos.** Butir non-teknisnya dipindahkan menjadi syarat Gerbang 15.
3. **Semua pengguna nyata masuk setelah S1 selesai**, tanpa menunggu Gerbang 15. Gerbang 15 tetap tercatat belum lolos sampai butirnya terbukti, dan butir non-teknis dikerjakan sambil SSK dipakai.
4. **Cadangan luar-host disiapkan oleh pengembang dan dijalankan oleh pemilik.** Pemilik membuat kunci, menentukan tujuan luar-host, dan menjalankan cadangan pertama serta latihan pemulihan, sesuai pedoman server.
5. **Isu non-teknis tetap terbuka** dan diberi label `status:blocked`, dengan komentar yang menyebut pengecualian ini.

## Yang tidak berubah

- Pengguna nyata hanya masuk setelah **cadangan luar-host dibuat dan satu latihan pemulihan berhasil** (pilihan 4). Ini satu-satunya syarat non-kode sebelum pengguna nyata.
- Semua aturan teknis tetap berlaku: satu modul `ssk`, tabel `awcms_ssk_*` dengan `FORCE ROW LEVEL SECURITY`, migrasi bernomor 9000 sampai 9999, otorisasi di API dan basis data, data contoh sintetis di repo, dan tidak ada data pasien.
- Nilai yang belum diputuskan tetap ditulis `(ditetapkan pemilik; belum ditetapkan)`. Pengecualian ini tidak memutuskan OD apa pun.
- Agen tetap tidak menandatangani, memberi nomor, atau menyetujui naskah resmi, dan tidak menyatakan gerbang lolos.

## Akibat dan risiko yang diterima pemilik

- **Data pribadi:** dinas memproses data pegawai dan tamu sebelum DPIA disetujui dan sebelum dasar pemrosesan diperiksa bagian hukum (UU 27/2022). Pengendalinya tetap dinas (OD-10).
- **Kearsipan:** jadwal retensi daerah belum ada, dan Perbup 9/2020 mewajibkan pemusnahan arsip lewat panitia dan berita acara. Penghapusan otomatis tetap dimatikan.
- **Naskah elektronik:** jalur TTE lewat SSK tetap mati sampai ada pendapat tertulis (OD-17). Pengguna memakai jalur kertas atau SRIKANDI.
- **Usabilitas:** layar belum diuji pengguna. Masalah yang ditemukan saat dipakai menjadi issue biasa.
- **Struktur organisasi:** susunan instalasi farmasi dan wilayah kerja puskesmas masih usulan sampai data dinas diterima. Admin dapat memperbaikinya karena hierarki adalah data (ADR-SSK-0010).

## Cara mencabut

Pemilik dapat mencabut pengecualian ini kapan saja. Kode yang sudah ada tetap di repo, tetapi pengguna baru tidak ditambahkan sampai Gerbang 15 lolos.
