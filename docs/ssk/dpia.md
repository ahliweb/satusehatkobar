# DPIA-001: Penugasan dan perjalanan dinas pegawai

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 3: penilaian dampak awal slice S1, menunggu penetapan dasar hukum oleh pejabat berwenang.`

| Isian | Nilai |
| --- | --- |
| Pemrosesan | Pengelolaan agenda, Surat Tugas, SPD, dan persetujuannya |
| Pengendali | (ditetapkan pemilik; belum ditetapkan) |
| Prosesor | Pengelola infrastruktur dan penyimpanan (belum ditetapkan) |
| Pejabat Pelindungan Data Pribadi | (ditetapkan pemilik; belum ditetapkan) |
| Terkait | REQ-033 sampai REQ-036, THR-001, THR-002, THR-012 |
| Keadaan | Draf. Belum disetujui siapa pun |

## 1. Tujuan

Data dipakai untuk menugaskan pegawai, memeriksa kewajaran penugasan dan biaya, menerbitkan surat resmi, dan mempertanggungjawabkan keputusan. Penilaian kinerja individu dan pelacakan lokasi **bukan** tujuan. Memakai data ini untuk tujuan itu memerlukan DPIA baru.

## 2. Data dan subjeknya

| Data | Kelas | Subjek | Tempat |
| --- | --- | --- | --- |
| Nama, NIP, pangkat, jabatan | Pribadi umum (S2) | Pegawai pelaksana | modul kepegawaian; cuplikan putaran dan dokumen |
| Tanggal dan tujuan perjalanan | Pribadi umum (S2) | Pegawai pelaksana | `awcms_ssk_duty_order_destinations` |
| Rincian biaya per orang | Pribadi umum (S2) | Pegawai pelaksana | `awcms_ssk_duty_order_cost_lines` |
| Keputusan dan alasannya | Pribadi umum (S2) | Pejabat | `awcms_ssk_approval_decisions` |
| Pindaian tanda tangan | Pribadi umum (S2) | Pejabat, pelaksana | penyimpanan objek privat |

Tidak ada data pribadi spesifik (S3) yang dirancang. Data pasien dilarang. Isian teks bebas tetap dapat disalahgunakan, sehingga formulir memberi petunjuk dan pejabat unit memeriksanya.

## 3. Dasar pemrosesan

Usulan: pelaksanaan tugas dan kewenangan pengendali menurut peraturan perundang-undangan. Persetujuan pegawai **tidak** diusulkan sebagai dasar, karena hubungan kerja membuat penolakan sulit dilakukan secara bebas. Penetapannya menunggu bagian hukum (OD-10).

## 4. Aliran dan penerima

```mermaid
flowchart LR
    HR[Modul kepegawaian] -->|nama, NIP, jabatan| ST[ST dan putaran]
    ST -->|isi lengkap| A[Penyetuju langkah]
    ST -->|isi tanpa angka biaya| O[Operator surat]
    ST -->|baca saja| U[Auditor]
    ST --> D[Dokumen dan pindaian]
    D --> X[Cetakan kertas]
```

Diagram menunjukkan bahwa data berhenti di dalam lembaga; satu-satunya keluaran ke luar sistem adalah cetakan kertas.

Tidak ada pengiriman ke pihak ketiga atau ke luar negeri pada S1. Lokasi server dan penyimpanan belum dipilih dan harus dicatat di sini sebelum pilot.

## 5. Retensi

Angka berikut usulan dari konsep lama, menunggu jadwal retensi arsip resmi (OD-09).

| Data | Usulan | Setelahnya |
| --- | --- | --- |
| ST, putaran, keputusan, dokumen, pindaian | 5 tahun aktif dan 5 tahun inaktif | Dinilai kembali menurut jadwal resmi |
| Agenda | 2 tahun aktif dan 3 tahun inaktif | Dinilai kembali |
| Buku nomor | Selama dokumen terlama di dalamnya | Mengikuti dokumen |

Penghapusan otomatis **tidak** dinyalakan sampai OD-09 selesai. Menghapus arsip negara sebelum waktunya lebih sulit dipulihkan daripada menyimpannya sedikit lebih lama.

## 6. Hak subjek data

| Hak | Jalur |
| --- | --- |
| Akses | Pegawai melihat setiap ST yang memuat dirinya (REQ-013). Salinan lengkap lewat fitur hak subjek data modul `data_lifecycle` |
| Koreksi | Data kepegawaian dikoreksi di modul kepegawaian. Dokumen terbit tidak diubah, melainkan dicabut dan diterbitkan ulang |
| Penghapusan | Dibatasi kewajiban kearsipan. Permohonan dicatat dan dijawab tertulis (SOP-004) |
| Keberatan | Disampaikan ke pengendali (SOP-004) |

## 7. Risiko terhadap pegawai

| ID | Risiko | Kemungkinan | Dampak | Mitigasi | Sisa |
| --- | --- | --- | --- | --- | --- |
| R1 | Rekan melihat biaya perjalanan orang lain | Sedang | Sedang | Izin biaya terpisah, cakupan langkah | Rendah |
| R2 | NIP dikumpulkan dari hasil pencarian | Sedang | Sedang | Samaran, batas halaman, audit | Rendah |
| R3 | Pola perjalanan dipakai menilai individu | Rendah | Tinggi | Tujuan dibatasi, tidak ada peringkat individu | Sedang |
| R4 | Pindaian tanda tangan disalahgunakan | Rendah | Tinggi | Penyimpanan privat, unduhan diaudit | Sedang |
| R5 | Data pasien ditulis di uraian tugas | Sedang | Tinggi | Petunjuk isian, tinjauan pejabat unit, pencabutan | Sedang |

## 8. Privasi sejak desain

| Kewajiban | Mendarat di |
| --- | --- |
| Samaran NIP | layar UI-05; operasi `sskStaffSearch` |
| Biaya terpisah | operasi `sskDutyCostsGet` |
| Retensi per tabel | [katalog model data](katalog/model-data.md) |
| Tanpa data pribadi di peristiwa dan log | `kontrak/asyncapi.yaml`, REQ-036 |
| Data contoh sintetis | gerbang `bun run audit:data-pribadi` |

## 9. Register pemrosesan

| Isian | Nilai |
| --- | --- |
| ID | PRC-001 |
| Kegiatan | Penugasan dan perjalanan dinas pegawai |
| Kategori subjek | Pegawai ASN dan non-ASN, pejabat |
| Penerima | Pejabat penyetuju, keuangan, operator surat, auditor |
| Transfer luar negeri | Tidak ada menurut rancangan; diperiksa lagi saat memilih penyimpanan |
| Pengamanan | RLS, samaran, audit, MFA pejabat (usulan), enkripsi saat transit |

## 10. Bila terjadi kebocoran

Pengendali wajib memberi tahu subjek data dan lembaga berwenang paling lambat 3 x 24 jam menurut UU 27/2022. Prosedur fondasi ada di runbook insiden `apps/cms`; daftar kontak daerah belum ditetapkan (OD-10).

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
