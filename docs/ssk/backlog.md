# Backlog

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Rancangan issue slice S1. Belum ada issue yang dibuat di GitHub.`

Judul mengikuti `[Fase/SEQ] jenis: ringkasan`. Ukuran hanya S atau M. Issue dibuat setelah pemilik menyetujui daftar ini. Fase K dapat dimulai sekarang; fase S1 menunggu [Gerbang 9](gerbang-9.md).

## Fase K: sebelum Gerbang 9

| Judul | Ukuran | Bergantung pada |
| --- | --- | --- |
| `[K/01] riset: ukur proses ST manual selama satu bulan` | M | - |
| `[K/02] riset: uji prototipe dengan 5 sampai 8 pegawai` | M | - |
| `[K/03] tugas: selesaikan OD-01 tentang SRIKANDI dan nomor surat` | S | - |
| `[K/04] tugas: kumpulkan peraturan bupati dan jadwal retensi` | S | - |
| `[K/05] tugas: selesaikan OD-02 sampai OD-06, OD-08, OD-10` | M | K/04 |
| `[K/06] tugas: nonaktifkan modul template yang tidak dipakai per tenant` | M | - |
| `[K/07] tugas: perbarui spesifikasi dari hasil uji dan keputusan` | M | K/02, K/05 |
| `[K/08] tugas: tinjauan Gerbang 9 oleh orang selain penyusun` | S | K/07 |

## Fase S1: setelah Gerbang 9

Setiap irisan dikerjakan berurutan: layar terhadap mock (11.1), server dan database (11.2), lalu penyatuan (11.3).

| Irisan | Kebutuhan | Issue | Ukuran | Bergantung pada |
| --- | --- | --- | --- | --- |
| A. Kerangka modul | REQ-033, REQ-036 | S1/01 kerangka modul `ssk`, izin, uji RLS | M | K/08 |
| B. Data induk | REQ-030, REQ-031 | S1/02 layar, S1/03 server, S1/04 penyatuan | M, M, S | A |
| C. Alur dan templat | REQ-029, REQ-032 | S1/05 layar, S1/06 server, S1/07 penyatuan | M, M, S | B |
| D. Agenda | REQ-001 sampai REQ-004 | S1/08 layar, S1/09 server, S1/10 penyatuan | M, M, S | B |
| E. Draf ST dan biaya | REQ-005 sampai REQ-010, REQ-034, REQ-035 | S1/11 layar, S1/12 server, S1/13 penyatuan | M, M, S | D |
| F. Pengajuan dan persetujuan | REQ-011 sampai REQ-022 | S1/14 layar, S1/15 pengajuan, S1/16 keputusan, S1/17 penyatuan | M, M, M, S | C, E |
| G. Dokumen | REQ-023 sampai REQ-028 | S1/18 layar, S1/19 penerbitan, S1/20 unggahan dan penyimpanan PDF, S1/21 pemindaian berkas, S1/22 penyatuan | M, M, M, M, S | F |
| H. Kesiapan | REQ-037, NFR | S1/23 uji beban, S1/24 ekspor keluar, S1/25 metrik dan peringatan, S1/26 runbook | M, M, S, S | G |

## Setiap issue memuat

Tujuan satu kalimat, REQ dan TST yang dipenuhi, kriteria penerimaan, yang tidak dikerjakan, dan ketergantungan. Skenario TST diambil apa adanya dari [katalog kebutuhan](katalog/kebutuhan.md).

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
