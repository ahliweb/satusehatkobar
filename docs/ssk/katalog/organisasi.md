# Struktur organisasi dan jenjang wilayah

> Dihasilkan dari `docs/ssk/spec/organization.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

## Jenis unit

```mermaid
flowchart TD
    dinas["Dinas Kesehatan<br/>Kepala Dinas"]
    sekretariat["Sekretariat<br/>Sekretaris"]
    subbagian["Subbagian<br/>Kepala Subbagian"]
    bidang["Bidang<br/>Kepala Bidang"]
    puskesmas["UPTD Puskesmas<br/>Kepala Puskesmas"]
    tata_usaha_puskesmas["Tata usaha puskesmas<br/>Kepala Tata Usaha"]
    klaster["Klaster puskesmas<br/>Penanggung jawab klaster"]
    pustu["Puskesmas Pembantu<br/>Penanggung jawab pustu"]
    poskesdes["Pos Kesehatan Desa<br/>Penanggung jawab poskesdes"]
    rumah_sakit["UPTD Rumah Sakit<br/>Direktur"]
    subbagian_tu_rs["Subbagian Tata Usaha rumah sakit<br/>Kepala Subbagian Tata Usaha"]
    seksi_rs["Seksi rumah sakit<br/>Kepala Seksi"]
    instalasi_farmasi["UPTD Instalasi Farmasi Kabupaten<br/>Kepala UPTD"]
    laboratorium_kesehatan["UPTD Laboratorium Kesehatan<br/>Kepala UPTD"]
    subbagian_tu_uptd["Subbagian Tata Usaha UPTD<br/>Kepala Subbagian Tata Usaha"]
    dinas --> sekretariat
    sekretariat --> subbagian
    dinas --> bidang
    dinas --> puskesmas
    puskesmas --> tata_usaha_puskesmas
    puskesmas --> klaster
    puskesmas --> pustu
    puskesmas --> poskesdes
    dinas --> rumah_sakit
    rumah_sakit --> subbagian_tu_rs
    rumah_sakit --> seksi_rs
    dinas --> instalasi_farmasi
    dinas --> laboratorium_kesehatan
    instalasi_farmasi --> subbagian_tu_uptd
    laboratorium_kesehatan --> subbagian_tu_uptd
```

Diagram menunjukkan jenis unit yang sah di bawah setiap induk; satu kabupaten memiliki banyak unit untuk jenis yang sama.

| Jenis | Induk | Pimpinan | Wilayah kerja | Dasar | Status |
| --- | --- | --- | --- | --- | --- |
| Dinas Kesehatan | - | Kepala Dinas | - | Perbup Kotawaringin Barat 79/2022 Pasal 5 | terverifikasi |
| Sekretariat | Dinas Kesehatan | Sekretaris | - | Perbup 79/2022 Pasal 8 | terverifikasi |
| Subbagian | Sekretariat | Kepala Subbagian | - | Perbup 79/2022 Pasal 11 sampai 13: Tata Usaha; Verifikasi dan Akuntansi | terverifikasi |
| Bidang | Dinas Kesehatan | Kepala Bidang | - | Perbup 79/2022 Pasal 14 sampai 21: empat bidang | terverifikasi |
| UPTD Puskesmas | Dinas Kesehatan | Kepala Puskesmas | Desa atau kelurahan | Perbup 79/2022 Pasal 22; Permenkes 19/2024 Pasal 49 ayat (2), 51, dan 52 | terverifikasi |
| Tata usaha puskesmas | UPTD Puskesmas | Kepala Tata Usaha | - | Permintaan pemilik; tidak ada dalam susunan Permenkes 19/2024 Pasal 52; jenis unit opsional menurut keputusan OD-15 | diputuskan |
| Klaster puskesmas | UPTD Puskesmas | Penanggung jawab klaster | - | Permenkes 19/2024 Pasal 54: lima klaster | terverifikasi |
| Puskesmas Pembantu | UPTD Puskesmas | Penanggung jawab pustu | Desa atau kelurahan | Permenkes 19/2024 Pasal 61 | terverifikasi |
| Pos Kesehatan Desa | UPTD Puskesmas | Penanggung jawab poskesdes | Desa atau kelurahan | Permintaan pemilik; Permenkes 19/2024 Pasal 61 menyebut pustu atau bentuk lainnya; jenis unit opsional menurut keputusan OD-15 | diputuskan |
| UPTD Rumah Sakit | Dinas Kesehatan | Direktur | - | Perbup 41/2025 Pasal 4 untuk RSUD Kutaringin; kelasnya tidak disebut di sana | terverifikasi |
| Subbagian Tata Usaha rumah sakit | UPTD Rumah Sakit | Kepala Subbagian Tata Usaha | - | Perbup 41/2025 Pasal 9 ayat (3): sekaligus pejabat keuangan BLUD | terverifikasi |
| Seksi rumah sakit | UPTD Rumah Sakit | Kepala Seksi | - | Perbup 41/2025 Pasal 9 ayat (2); nama seksinya belum ditemukan | terverifikasi |
| UPTD Instalasi Farmasi Kabupaten | Dinas Kesehatan | Kepala UPTD | - | Perbup 79/2022 Pasal 22; perbup pembentukannya belum ditemukan (OD-02) | usulan |
| UPTD Laboratorium Kesehatan | Dinas Kesehatan | Kepala UPTD | - | Perbup 79/2022 Pasal 22; Perbup 47/2025 mengakuinya sebagai BLUD; perbup pembentukannya belum ditemukan (OD-02) | usulan |
| Subbagian Tata Usaha UPTD | UPTD Instalasi Farmasi Kabupaten, UPTD Laboratorium Kesehatan | Kepala Subbagian Tata Usaha | - | Pola UPTD lain di kabupaten ini, misalnya Perbup 5/2021 | usulan |

## Alur persetujuan

| Tingkat | Langkah | Status |
| --- | --- | --- |
| Dinas | 1. Kepala bidang atau kepala subbagian<br>2. Sekretaris dinas<br>3. Kepala Subbagian Verifikasi dan Akuntansi (bila berbiaya)<br>4. Kepala Dinas | diputuskan |
| Puskesmas | 1. Penanggung jawab klaster, pustu, atau poskesdes (bila ST dari subunit)<br>2. Kepala tata usaha atau penanggung jawab klaster manajemen<br>3. Pejabat keuangan puskesmas (bila berbiaya)<br>4. Kepala Puskesmas | diputuskan |
| Rumah sakit | 1. Kepala seksi (bila ST dari subunit)<br>2. Kepala Subbagian Tata Usaha selaku pejabat keuangan<br>3. Direktur | diputuskan |
| UPTD lain | 1. Kepala Subbagian Tata Usaha<br>2. Kepala UPTD | usulan |

## Penanda tangan naskah

| Naskah | Penanda tangan | Berlaku untuk | Dasar | Status |
| --- | --- | --- | --- | --- |
| ST | Kepala Dinas | ST dinas | Perbup 7/2025 Lampiran II; Perbup 2/2024 Pasal 6 ayat (2) huruf c | terverifikasi |
| ST | Kepala UPTD atau Direktur | ST puskesmas, rumah sakit, dan UPTD lain | Perbup 7/2025 Lampiran II memberi wewenang; keputusan OD-16 | diputuskan |
| ST | Kepala Dinas | ST pegawai UPTD, templat cadangan bila kepala dinas harus menandatangani | Perbup 2/2024 Pasal 6; keputusan OD-16 | diputuskan |
| ST | Bupati | Perjalanan dinas kepala dinas sendiri; di luar SSK | Perbup 2/2024 Pasal 6 ayat (2) huruf a | terverifikasi |
| SPD | Pejabat Pembuat Komitmen | SPD, bentuk yang berlaku sekarang | Perbup 7/2025 Pasal 7 ayat (4); keputusan OD-04 | diputuskan |
| SPD | Pengguna Anggaran atau Kuasa Pengguna Anggaran | SPD, templat cadangan (bentuk Perbup 2/2024) | Perbup 2/2024 Pasal 1 angka 29 dan Lampiran I; keputusan OD-04 | diputuskan |

## Jenjang pemangku kepentingan

| Jenjang | Contoh | Jadwal | Rekap | Tanda terima |
| --- | --- | --- | --- | --- |
| Pusat | kementerian | - | ya | - |
| Provinsi | dinas kesehatan provinsi | - | ya | - |
| Kabupaten | sekretariat daerah, perencanaan, inspektorat | ya | ya | - |
| Kecamatan | camat | ya | ya | ya |
| Desa atau kelurahan | kepala desa, lurah | ya | ya | ya |
| RW | ketua RW; melihat semua RT di bawahnya | ya | - | ya |
| RT | ketua RT | ya | - | ya |
