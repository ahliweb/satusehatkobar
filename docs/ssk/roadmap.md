# Roadmap

## Metadata

- Version: `v0.2.0`
- Last updated: `2026-12-15`
- Changeset: `Menambah slice T1 buku tamu.`

```mermaid
flowchart LR
    F[Fondasi<br/>selesai] --> P[Uji prototipe<br/>dan keputusan]
    P --> G9{Gerbang 9}
    G9 --> S1[S1 Agenda sampai ST]
    S1 --> Pilot[Pilot satu dinas<br/>dan satu puskesmas]
    Pilot --> G15{Gerbang 15}
    G15 --> S2[S2 Laporan dan bukti]
    S1 --> T9{Gerbang 9<br/>slice E2}
    Izin[Izin dan kredensial<br/>BSrE, Diskominfo, ANRI] --> T9
    T9 --> E2[E2 TTE dan SRIKANDI]
    S1 --> B9{Gerbang 9<br/>slice T1}
    B9 --> T1[T1 Buku tamu<br/>dan QR]
    S1 --> E9{Gerbang 9<br/>slice E1}
    E9 --> E1[E1 Akses mitra<br/>pusat sampai RT]
    S2 --> S3[S3 Arsip]
    S2 --> S4[S4 Dasbor dan SPM]
    S2 --> S5[S5 Publikasi]
    S3 --> S6[S6 Integrasi]
```

Diagram menunjukkan bahwa dua pekerjaan berikutnya adalah milik manusia, dan bahwa akses mitra, naskah elektronik, dan buku tamu menyusul S1 tanpa menahannya.

| Urutan | Pekerjaan | Pelaku utama | Selesai bila |
| --- | --- | --- | --- |
| 1 | Uji prototipe dengan 5 sampai 8 pegawai | Pemilik dan moderator | Tabel hasil [ux.md](ux.md) terisi |
| 2 | Keputusan OD yang menahan Gerbang 9 | Pemilik dan dinas | Tercatat di [keputusan-terbuka.md](keputusan-terbuka.md) |
| 3 | Perbaiki spesifikasi menurut 1 dan 2 | Pengembang | `bun run ssk:spec:check` bersih |
| 4 | Tinjauan Gerbang 9 oleh orang lain | Pemilik | Berita acara |
| 5 | Bangun S1 per irisan vertikal | Pengembang | Backlog S1 selesai |
| 6 | Staging, UAT, pilot | Dinas | Berita acara Gerbang 15 |
| 7 | OD-13, uji UXT-007 dan UXT-008, Gerbang 9 slice E1 | Pemilik, dinas, satu kecamatan | Berita acara |
| 8 | Bangun E1 dan coba di satu kecamatan | Pengembang, dinas | Berita acara Gerbang 15 |
| 9 | Urus lima kebutuhan di [integrasi.md](integrasi.md) bagian 7 | Pemilik, Diskominfo, dinas kearsipan | Kredensial pengembangan diterima dan OD-17 dijawab |
| 10 | Bangun E2: SRIKANDI manual, lalu TTE | Pengembang | Berita acara Gerbang 15 |
| 11 | OD-21 sampai OD-24, uji UXT-011 dan UXT-012, Gerbang 9 slice T1 | Pemilik, dinas, satu puskesmas | Berita acara |
| 12 | Bangun T1 dan coba di lobi dinas dan satu puskesmas | Pengembang, dinas | Berita acara Gerbang 15 |

Tanggal (ditetapkan pemilik; belum ditetapkan).

## Changelog

### 2026-12-15 - v0.2.0

- Slice T1 buku tamu.

### 2026-12-15 - v0.1.0

- Versi awal.
