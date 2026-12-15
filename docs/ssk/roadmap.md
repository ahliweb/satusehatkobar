# Roadmap

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Urutan slice tanpa tanggal yang dijanjikan.`

```mermaid
flowchart LR
    F[Fondasi<br/>selesai] --> P[Uji prototipe<br/>dan keputusan]
    P --> G9{Gerbang 9}
    G9 --> S1[S1 Agenda sampai ST]
    S1 --> Pilot[Pilot satu dinas<br/>dan satu puskesmas]
    Pilot --> G15{Gerbang 15}
    G15 --> S2[S2 Laporan dan bukti]
    S2 --> S3[S3 Arsip]
    S2 --> S4[S4 Dasbor dan SPM]
    S2 --> S5[S5 Publikasi]
    S3 --> S6[S6 Integrasi]
```

Diagram menunjukkan bahwa dua pekerjaan berikutnya adalah milik manusia: menguji prototipe dan mengambil keputusan.

| Urutan | Pekerjaan | Pelaku utama | Selesai bila |
| --- | --- | --- | --- |
| 1 | Uji prototipe dengan 5 sampai 8 pegawai | Pemilik dan moderator | Tabel hasil [ux.md](ux.md) terisi |
| 2 | Keputusan OD yang menahan Gerbang 9 | Pemilik dan dinas | Tercatat di [keputusan-terbuka.md](keputusan-terbuka.md) |
| 3 | Perbaiki spesifikasi menurut 1 dan 2 | Pengembang | `bun run ssk:spec:check` bersih |
| 4 | Tinjauan Gerbang 9 oleh orang lain | Pemilik | Berita acara |
| 5 | Bangun S1 per irisan vertikal | Pengembang | Backlog S1 selesai |
| 6 | Staging, UAT, pilot | Dinas | Berita acara Gerbang 15 |

Tanggal (ditetapkan pemilik; belum ditetapkan).

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
