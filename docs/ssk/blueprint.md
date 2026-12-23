# Blueprint

## Metadata

- Version: `v0.1.4`
- Last updated: `2026-12-23`
- Changeset: `Bagian 8: ekspor keluar memuat gambar logo kop surat (REQ-080, #251). Sebelumnya: Bagian 4 dan 8: ekspor keluar memuat biaya dan NIP lengkap dengan peran basis data sendiri (ADR-SSK-0016). Sebelumnya: Bagian 8: perintah ekspor ada (S1/24). Sebelumnya: Bagian 6 dan 7: sasaran kualitas dan kekritisan important ditetapkan pemilik (OD-12), belum diukur. Sebelumnya: langkah 1.`

## 1. Masalah dan tujuan

Surat Tugas dan SPD dibuat dengan mengetik ulang data yang sama, diedarkan untuk ditandatangani, dan sulit dilacak posisinya. Kesalahan yang mahal, seperti tanggal tumpang tindih, baru terlihat saat pemeriksaan. Pernyataan ini berasal dari konsep lama dan **belum diuji dengan pegawai**; wawancaranya ada di [ux.md](ux.md) §5.

Tujuan slice pertama (S1): satu ST dapat berjalan dari agenda sampai pindaian bertanda tangan tanpa pengetikan ulang, dan siapa pun yang berhak dapat melihat posisinya.

## 2. Batas

| Di dalam SSK                                                      | Di luar SSK                                                                         |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Agenda, ST, SPD, persetujuan, penomoran, pindaian bertanda tangan | Rekam medis dan data pasien dalam bentuk apa pun                                    |
| Rencana biaya perjalanan                                          | Pembayaran, penatausahaan, dan pertanggungjawaban anggaran (sistem keuangan daerah) |
| Register pejabat untuk kebutuhan alur                             | Data induk kepegawaian resmi                                                        |
| Salinan kerja dokumen terbit                                      | Pengelolaan arsip resmi nasional                                                    |
| Jadwal dan rekap untuk mitra wilayah yang punya akun (slice E1)   | Informasi kegiatan untuk umum (slice S5)                                            |

**Hubungan dengan SRIKANDI.** SRIKANDI ditetapkan sebagai aplikasi umum kearsipan dinamis yang berlaku nasional lewat Keputusan Menteri PANRB 679/2020, dan pemerintah daerah diminta menerapkannya. SSK karena itu **tidak** memosisikan diri sebagai pengganti tata naskah atau arsip resmi. Pembagian tugas keduanya, terutama sistem mana yang memberi nomor surat, adalah keputusan terbuka OD-01 dan harus selesai sebelum Gerbang 9.

## 3. Konteks sistem (C4 tingkat 1)

```mermaid
flowchart TB
    P[Pegawai, pejabat, keuangan,<br/>operator surat, admin, auditor]
    SSK[Satu Sehat Kobar]
    Mitra[Mitra wilayah<br/>pusat, provinsi, kabupaten,<br/>kecamatan, desa, RW, RT]
    Pub[Masyarakat]
    Site[Situs publik SSK]
    Esign[Esign Client Service<br/>BSrE, jaringan daerah]
    Sri[SRIKANDI]
    Ext[SIMPEG, SIPD, SATUSEHAT]
    P -->|agenda, ST, keputusan| SSK
    Mitra -.->|slice E1: jadwal dan rekap| SSK
    Pub --> Site
    SSK -.->|slice E2: tanda tangan| Esign
    SSK -.->|slice E2: naskah dan arsip| Sri
    SSK -.->|slice S6, belum dirancang| Ext
```

Diagram menunjukkan bahwa slice S1 hanya melayani pegawai; mitra wilayah masuk di slice E1 dengan akun, dan masyarakat umum hanya mencapai situs publik.

**Lembaga yang dilayani.** Dinas (sekretariat dan empat bidang) beserta unit teknisnya: puskesmas dengan klaster, pustu, dan poskesdes; rumah sakit kelas D pratama; instalasi farmasi kabupaten; dan laboratorium kesehatan. Hierarki, dasar aturan, dan alur persetujuannya ada di [katalog organisasi](katalog/organisasi.md).

## 4. Wadah dan batas kepercayaan (C4 tingkat 2)

```mermaid
flowchart LR
    subgraph B1[Perangkat pegawai, tidak dipercaya]
        Br[Peramban]
    end
    subgraph B2[Aplikasi]
        CMS[apps/cms<br/>Astro SSR di Bun]
        Job[Pekerja terjadwal<br/>pemindaian, pengingat]
        Exp[Ekspor keluar<br/>dijalankan operator]
    end
    subgraph B3[Data]
        PG[(PostgreSQL 18<br/>FORCE RLS)]
        Obj[(Penyimpanan objek privat)]
    end
    Br -->|HTTPS, cookie sesi| CMS
    CMS -->|peran awcms_app| PG
    CMS -->|unggah dan unduh| Obj
    Job -->|peran awcms_worker| PG
    Job --> Obj
    Exp -->|peran awcms_ssk_export, hanya selama ekspor| PG
    Exp -->|baca| Obj
```

Diagram menunjukkan tiga zona: peramban tidak dipercaya, aplikasi menegakkan izin, dan database menegakkannya sekali lagi lewat RLS.

Rancangan teknis lengkapnya, termasuk alur, transaksi, kapasitas, dan kegagalan, ada di [system-design.md](system-design.md).

Peramban tidak pernah mendapat alamat langsung ke penyimpanan objek. Setiap unduhan melewati pemeriksaan izin aplikasi.

## 5. Pemetaan ke modul AWCMS

| Kebutuhan                        | Modul yang dipakai                 | Cara                                        |
| -------------------------------- | ---------------------------------- | ------------------------------------------- |
| Akun, sesi, MFA, peran, izin     | `identity_access`                  | dipakai langsung                            |
| Tenant dan unit                  | `tenant_admin`                     | `awcms_offices`, dilapisi `awcms_ssk_units` |
| Pegawai                          | `hr_workforce`, `profile_identity` | dibaca lewat port, tidak disalin            |
| Peristiwa dan pekerja            | `domain_event_runtime`             | outbox                                      |
| Notifikasi perangkat             | `push_delivery`                    | Web Push, opsional, mati sejak awal         |
| Audit                            | `logging`                          | `recordAuditEvent`                          |
| Retensi                          | `data_lifecycle`                   | deskriptor per tabel                        |
| Agenda, ST, persetujuan, dokumen | modul baru `ssk`                   | satu modul aditif                           |

`workflow_approval` sengaja tidak dipakai; alasannya di [ADR-SSK-0003](adr/0003-ssk-memiliki-alur-persetujuan.md).

## 6. Kebutuhan kualitas

Angka di bawah **ditetapkan pemilik** pada 17 Desember 2026 (OD-12) sebagai sasaran. Tidak satu pun sudah diukur; masing-masing dibuktikan dengan cara di kolom terakhir sebelum Gerbang 15.

| ID     | Kualitas                  | Sasaran                           | Cara mengukur           |
| ------ | ------------------------- | --------------------------------- | ----------------------- |
| NFR-01 | Waktu jawab API baca, p95 | 500 ms pada 200 pengguna aktif    | uji beban di staging    |
| NFR-02 | Ketersediaan jam kerja    | 99,5% per bulan                   | pemantau luar           |
| NFR-03 | RPO                       | 24 jam                            | umur cadangan terakhir  |
| NFR-04 | RTO                       | 8 jam kerja                       | latihan pemulihan       |
| NFR-05 | Aksesibilitas             | WCAG 2.2 AA                       | axe dan uji papan ketik |
| NFR-06 | Lebar layar terkecil      | 360 piksel tanpa gulir mendatar   | uji Playwright          |
| NFR-07 | Ukuran pindaian           | paling besar 10 MB                | ditolak server          |
| NFR-08 | Jejak                     | setiap tulis punya correlation ID | uji kontrak             |

## 7. Kekritisan dan layanan

Kekritisan: **important** (ditetapkan pemilik 17 Desember 2026, OD-12). Bila SSK berhenti, ST masih dapat dibuat dengan cara lama, tetapi antrean dan nomor terganggu.

## 8. Rencana keluar (EXIT-001)

| Pertanyaan                        | Jawaban rancangan                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Data apa yang harus bisa dibawa   | Unit, pejabat, agenda, ST, biaya, keputusan, buku nomor, cuplikan surat, logo kop, pindaian |
| Bentuknya                         | CSV UTF-8 per tabel, JSON per cuplikan, PDF dan gambar asli dengan daftar SHA-256  |
| Ketergantungan yang sulit diganti | PostgreSQL (RLS dan trigger). Penyimpanan objek dapat diganti selama kompatibel S3 |
| Siapa yang bisa melanjutkan       | Siapa pun dengan repo ini: lisensi MIT, tanpa layanan berlisensi                   |
| Kapan diuji                       | Sebelum Gerbang 15 rilis pertama, dengan ekspor ke lingkungan kosong               |

Perintah ekspornya ada sejak S1/24: `bun run ssk:export` menulis folder berisi CSV per tabel, JSON per cuplikan, PDF asli, gambar logo kop, `manifest.json`, dan `SHA256SUMS`, dan `bun run ssk:export:verify` memeriksa salinannya tanpa sambungan ke basis data. Pengujiannya ke lingkungan kosong ada di `ssk-export.integration.test.ts` (tabel dibaca kembali dari CSV ke skema kosong dan disamakan baris demi baris); **uji ke lingkungan kosong yang sebenarnya, sebelum Gerbang 15, tetap langkah operator** ([penerapan.md](penerapan.md) bagian 14). Foldernya memuat biaya dan NIP lengkap, jadi rahasia seluruhnya; perintah itu berjalan dengan peran basis data tersendiri yang dibuka operator untuk satu ekspor (OD-27, [ADR-SSK-0016](adr/0016-ekspor-keluar-memuat-biaya-dan-nip.md)).

## Changelog

### 2026-12-23 - v0.1.4

- Bagian 8: ekspor keluar juga membawa gambar logo kop surat (REQ-080, #251).

### 2026-12-22 - v0.1.3

- Bagian 4: ekspor keluar masuk diagram dengan peran basis datanya sendiri. Bagian 8: biaya dan NIP lengkap ikut (OD-27, ADR-SSK-0016).

### 2026-12-18 - v0.1.2

- Bagian 8: perintah ekspor sudah ada sejak S1/24; baris yang menyebut belum ada diganti dengan keadaan nyata dan OD-27.

### 2026-12-17 - v0.1.1

- Bagian 6 dan 7: usulan kualitas dan kekritisan ditetapkan pemilik sebagai sasaran (OD-12).

### 2026-12-15 - v0.1.0

- Versi awal.
