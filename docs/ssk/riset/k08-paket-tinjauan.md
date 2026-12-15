# K/08: paket tinjauan Gerbang 9 slice S1

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Draf definisi selesai tingkat issue, panduan tinjauan ancaman, dan ringkasan DPIA-001 untuk peninjau dan pengendali.`

Paket ini bahan untuk [#153](https://github.com/ahliweb/satusehatkobar/issues/153). Ia disusun oleh penyusun spesifikasi, jadi **bukan tinjauan**. Ia menyiapkan tiga butir [Gerbang 9](../gerbang-9.md) §2 yang memerlukan orang, supaya orang itu cukup memeriksa dan memutuskan:

| Butir §2                                    | Bagian di paket ini | Yang memutuskan                  |
| ------------------------------------------- | ------------------- | -------------------------------- |
| Definisi selesai tingkat issue disepakati   | §1                  | Pemilik                          |
| Tinjauan ancaman oleh orang selain penyusun | §2                  | Peninjau yang ditunjuk pemilik   |
| DPIA disetujui                              | §3                  | Pengendali data dan bagian hukum |

Tidak ada butir yang dinyatakan lolos di sini. Nama peninjau dan penandatangan tidak ditulis di repo; cukup peran dan tanggal.

## 1. Draf definisi selesai tingkat issue

Berlaku untuk setiap issue S1 setelah Gerbang 9. Ia menambah, bukan mengganti, Definition of Done di [AGENTS.md](../../../AGENTS.md) dan templat issue. Isinya draf sampai pemilik memilih untuk menyepakatinya.

### Semua issue S1

- [ ] Setiap kriteria penerimaan Given/When/Then di issue terpenuhi dan dibuktikan dengan uji yang menyebut TST-nya.
- [ ] REQ yang dipenuhi disebut di issue dan PR. Perubahan pada REQ, tabel, izin, operasi, atau aturan dibuat di `docs/ssk/spec/*.yaml` atau `docs/ssk/kontrak/*.yaml` lebih dulu, lalu `bun run ssk:spec` dijalankan.
- [ ] `bun run ssk:spec:check` bersih.
- [ ] Tidak ada nilai yang belum diputuskan ditulis sebagai fakta. Nilai yang menunggu OD tetap `(ditetapkan pemilik; belum ditetapkan)` dan dibaca dari pengaturan, bukan dari kode.
- [ ] Data contoh sintetis (`Pegawai Contoh 01`, NIP berawalan `99`, nomor berawalan `CONTOH/`). `bun run audit:data-pribadi` bersih.
- [ ] [status.md](../status.md) masih menggambarkan keadaan nyata.
- [ ] Semua leg `local-ci/*` wajib berstatus `SUCCESS` pada SHA kepala PR.

### Menurut jenis irisan

| Irisan         | Tambahan                                                                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11.1 Layar     | Dibangun terhadap mock dari kontrak (`bun run ssk:mock`), bukan terhadap server. Pemindaian axe tanpa pelanggaran `serious` atau `critical`; tanpa gulir mendatar pada 360 piksel; urutan papan ketik diperiksa tangan                                                    |
| 11.2 Server    | Tabel `awcms_ssk_*` dengan `FORCE ROW LEVEL SECURITY`, migrasi dalam pita `9000` sampai `9999`. Izin ditegakkan API **dan** database. Uji integrasi RLS membuktikan unit lain tidak terbaca. Larangan SOD yang ditegakkan trigger diuji dengan percobaan yang harus gagal |
| 11.3 Penyatuan | Layar dipindah dari mock ke server tanpa mengubah kontrak. Uji e2e menjalankan skenario TST dari ujung ke ujung. Galat kontrak dijawab dengan kode galat kontrak, bukan pesan bebas                                                                                       |

### Yang tidak termasuk

Uji usabilitas ulang, pengesahan SOP, dan Gerbang 15. Ketiganya punya bukti sendiri.

## 2. Panduan tinjauan ancaman

Untuk peninjau yang bukan penyusun. Waktu yang diperkirakan dua sampai tiga jam. Bahan: [threat-model.md](../threat-model.md), [access-control.md](../access-control.md), [katalog akses](../katalog/akses.md), [algoritma.md](../algoritma.md), dan prototipe di `design/prototype/index.html`.

### 2.1 Jalankan dulu

```text
bun run ssk:spec:check
bun run ssk:prototype:check
```

Catat keluarannya di lembar hasil. Pemeriksa yang gagal menghentikan tinjauan sampai diperbaiki.

### 2.2 Pertanyaan per ancaman

Untuk setiap THR-001 sampai THR-023 yang termasuk slice S1:

1. **Ancamannya nyata?** Apakah peninjau dapat membayangkan pelaku dan caranya di dinas atau puskesmas?
2. **Mitigasinya terdaftar?** Apakah setiap mitigasi menunjuk REQ, SOD, aturan, atau operasi yang ada di katalog?
3. **Penegaknya di tempat yang tepat?** Larangan yang menyangkut uang atau keabsahan surat harus ditegakkan database, bukan hanya layar.
4. **Sisa risikonya jujur?** Apakah penilaian sisa masuk akal, dan apakah ada sisa yang disebut "rendah" tanpa alasan?
5. **Ada yang terlewat?** Catat ancaman baru sebagai temuan, tidak ditulis langsung di model ancaman.

### 2.3 Hal yang patut dicoba di prototipe

Prototipe tidak membuktikan keamanan server, tetapi menunjukkan apakah rancangannya masuk akal.

- Masuk sebagai pembuat ST, lalu coba menyetujuinya sendiri (SOD-01).
- Masuk sebagai pelaksana, lalu coba memutuskan ST yang memuat dirinya (SOD-02).
- Ajukan dua ST berbiaya dengan tanggal bersentuhan untuk pegawai yang sama (ALG-005).
- Ubah isi ST setelah pejabat melihatnya, lalu periksa apakah keputusan meminta putaran baru (THR-005).
- Masuk sebagai akun mitra, lalu buka layar internal (THR-014, THR-015).

### 2.4 Celah yang sudah diakui

Jangan dihitung sebagai temuan baru, tetapi nilai apakah penanganannya cukup:

- Sebelas celah platform di [system-design.md](../system-design.md).
- Pemeriksaan kedua di model ancaman dilakukan penyusun yang sama.
- Uji papan ketik, pembaca layar, dan pegawai nyata belum dilakukan ([ux.md](../ux.md) §4).

### 2.5 Lembar hasil

| THR     | Nyata? | Mitigasi terdaftar? | Penegak tepat? | Sisa jujur? | Catatan |
| ------- | ------ | ------------------- | -------------- | ----------- | ------- |
| THR-001 |        |                     |                |             |         |
| ...     |        |                     |                |             |         |

Hasil akhir: **cukup** atau **belum cukup**, dengan daftar temuan. Temuan menjadi issue dan masuk #152. Peninjau mencatat perannya dan tanggal, tanpa nama.

## 3. Ringkasan DPIA-001 untuk pengendali dan bagian hukum

Ringkasan satu halaman dari [dpia.md](../dpia.md) bagian 1 sampai 10. Dokumen lengkapnya yang disetujui, bukan ringkasan ini.

**Apa yang diproses.** Nama, NIP, pangkat, jabatan, tanggal dan tujuan perjalanan, rincian biaya per orang, keputusan pejabat dan alasannya, serta pindaian surat bertanda tangan. Semuanya data pribadi umum menurut UU 27/2022. Tidak ada data pribadi spesifik yang dirancang, dan data pasien dilarang.

**Untuk apa.** Menugaskan pegawai, memeriksa kewajaran tugas dan biaya, menerbitkan surat resmi, dan mempertanggungjawabkan keputusan. Penilaian kinerja individu dan pelacakan lokasi **bukan** tujuan.

**Dasar yang diusulkan.** Pelaksanaan tugas dan kewenangan pengendali menurut peraturan. Persetujuan pegawai tidak diusulkan, karena hubungan kerja membuat penolakan tidak bebas.

**Siapa melihat apa.** Penyetuju melihat isi lengkap; operator surat melihat isi tanpa angka biaya; auditor membaca saja. Tidak ada pengiriman ke pihak ketiga atau ke luar negeri pada S1.

**Risiko yang tersisa sedang.** Pola perjalanan dipakai menilai individu (R3), pindaian tanda tangan disalahgunakan (R4), dan data pasien ditulis di uraian tugas (R5). Mitigasinya ada di DPIA §7.

**Yang belum ada dan harus diisi sebelum disetujui:**

1. Pengendali dan pejabat pelindungan data pribadi (OD-10).
2. Prosesor: pengelola infrastruktur dan lokasi penyimpanan.
3. Jadwal retensi resmi (OD-09). Sampai ada, penghapusan otomatis mati.
4. Daftar kontak bila terjadi kebocoran; pemberitahuan paling lambat 3 x 24 jam.

**Yang diminta dari pengendali dan bagian hukum.** Menyetujui DPIA-001 apa adanya, menyetujuinya dengan perubahan, atau menolaknya dengan alasan. Jawaban dicatat di DPIA dengan jabatan dan tanggal.

## 4. Kaitan standar

Paket ini tidak mengklaim kesesuaian.

| Bagian              | Rujukan                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| §1 Definisi selesai | ISO/IEC 27034-1 (keamanan aplikasi dalam siklus pengembangan); ISO/IEC 27002:2022 8.25, 8.28, 8.29 |
| §2 Tinjauan ancaman | ISO/IEC 27005:2022 (penilaian risiko); ISO/IEC 27002:2022 5.3, 8.27                                |
| §3 DPIA             | UU 27/2022 Pasal 34; ISO/IEC 27701 dan ISO/IEC 29134 (penilaian dampak privasi)                    |

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
