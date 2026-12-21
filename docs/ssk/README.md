# Dokumen produk Satu Sehat Kobar

## Metadata

- Version: `v0.3.1`
- Last updated: `2026-12-20`
- Changeset: `Keadaan sekarang: S1 ada di main, bukan lagi hanya draf. Sebelumnya: Tautan ke runbook operasi (S1/26). Sebelumnya: Tautan ke hasil uji beban dan ponsel (S1/23). Sebelumnya: Tautan ke daftar penyimpangan hulu. Sebelumnya: Tautan ke draf surat dan catatan riset peraturan. Sebelumnya: Menambah tautan ke penerapan.md.`

Satu Sehat Kobar (SSK) adalah aplikasi kerja internal untuk dinas kesehatan kabupaten dan fasilitas kesehatannya: merencanakan kegiatan, menerbitkan Surat Tugas, menyetujuinya secara bertingkat, dan menghasilkan dokumen resmi bernomor. Pemangku kepentingan dari pusat sampai RT kelak dapat melihat jadwal yang dibagikan kepada wilayahnya, dengan akun dan tanpa akses publik.

**Keadaan sekarang:** fondasi berjalan, spesifikasi slice S1, E1, E2, dan T1 lengkap sebagai draf, prototipe dapat diklik. Slice S1 (S1/01 sampai S1/26) sudah dibangun dan ada di `main`; produksi belum dipasang. Kode fitur dimulai atas pengecualian pemilik ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)); [Gerbang 9](gerbang-9.md) belum lolos. Keadaan rinci ada di [status.md](status.md).

## Baca menurut kebutuhan

| Anda ingin                                                        | Baca                                                                                                                                                                                                                             |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tahu apa yang sudah dan belum ada                                 | [status.md](status.md)                                                                                                                                                                                                           |
| Melihat angka uji beban dan pemakaian di ponsel                   | [hasil-uji-beban.md](hasil-uji-beban.md)                                                                                                                                                                                         |
| Memahami produk dan batasnya                                      | [blueprint.md](blueprint.md), [prd.md](prd.md)                                                                                                                                                                                   |
| Tahu apa yang diambil dari konsep lama                            | [asal-konsep.md](asal-konsep.md)                                                                                                                                                                                                 |
| Memutuskan hal yang masih terbuka                                 | [keputusan-terbuka.md](keputusan-terbuka.md)                                                                                                                                                                                     |
| Melihat standar internal yang berlaku                             | [adopsi-standar.md](adopsi-standar.md)                                                                                                                                                                                           |
| Menguji prototipe dengan pegawai                                  | [ux.md](ux.md), [bahan uji K/02](riset/k02-bahan-uji-usabilitas.md)                                                                                                                                                              |
| Menyiapkan pengukuran proses ST manual                            | [bahan pengukuran K/01](riset/k01-pengukuran-st-manual.md)                                                                                                                                                                       |
| Mengirim permintaan ke instansi dan membaca temuan peraturan      | [draf surat](riset/surat-permintaan-fase-k.md), [K/04 harga satuan](riset/k04-standar-harga-satuan.md), [K/04 tata kearsipan](riset/k04-tata-kearsipan.md), [sumber publik K/09, K/10, K/12](riset/k09-k10-k12-sumber-publik.md) |
| Menilai keamanan dan data pribadi                                 | [threat-model.md](threat-model.md), [dpia.md](dpia.md)                                                                                                                                                                           |
| Memeriksa rancangan data dan akses                                | [data-model.md](data-model.md), [access-control.md](access-control.md)                                                                                                                                                           |
| Melihat hierarki dinas, puskesmas, rumah sakit, dan UPTD lain     | [katalog organisasi](katalog/organisasi.md)                                                                                                                                                                                      |
| Tahu siapa di luar dinas yang dapat melihat apa                   | [access-control.md](access-control.md) bagian 8                                                                                                                                                                                  |
| Memahami hubungan dengan BSrE dan SRIKANDI                        | [integrasi.md](integrasi.md)                                                                                                                                                                                                     |
| Memahami buku tamu, kode QR, dan kata sandi titik                 | [buku-tamu.md](buku-tamu.md)                                                                                                                                                                                                     |
| Tahu modul template mana yang dinonaktifkan untuk SSK dan caranya | [modul-tenant.md](modul-tenant.md)                                                                                                                                                                                               |
| Tahu berkas hulu mana yang diubah modul `ssk`                     | [penyimpangan-hulu.md](penyimpangan-hulu.md)                                                                                                                                                                                     |
| Memahami cara sistem dibangun dan dijalankan                      | [system-design.md](system-design.md)                                                                                                                                                                                             |
| Memasang staging atau produksi di server Docker bersama           | [penerapan.md](penerapan.md)                                                                                                                                                                                                     |
| Menjalankan SSK sehari-hari (rilis, bootstrap, cadangan, peringatan, insiden)| [runbook-operasi.md](runbook-operasi.md)                                                                                                                                                                                         |
| Memeriksa aturan bisnis dan proses                                | [algoritma.md](algoritma.md), [proses-dan-sop.md](proses-dan-sop.md)                                                                                                                                                             |
| Memeriksa bentuk cetak ST dan SPD terhadap tata naskah daerah     | [naskah-cetak.md](naskah-cetak.md)                                                                                                                                                                                               |
| Memeriksa dasar aturan dan standar                                | [regulasi-dan-standar.md](regulasi-dan-standar.md)                                                                                                                                                                               |
| Tahu urutan pekerjaan berikutnya                                  | [roadmap.md](roadmap.md), [backlog.md](backlog.md)                                                                                                                                                                               |
| Tahu alasan sebuah pilihan teknis                                 | [adr/README.md](adr/README.md)                                                                                                                                                                                                   |

Prototipe mempersingkat dua hal. Pindaian langsung dianggap bersih, sedangkan di produk dokumen baru berstatus ditandatangani setelah pemindaian selesai. BSrE dan SRIKANDI hanya ditirukan; tidak ada layanan yang dihubungi.

## Sumber dan turunan

```mermaid
flowchart LR
    Spec["spec/*.yaml<br/>kebutuhan, data, akses, organisasi"] --> Check["bun run ssk:spec"]
    API["kontrak/openapi.yaml<br/>kontrak/asyncapi.yaml<br/>kontrak/bsre-esign.yaml"] --> Check
    Check --> Cat["katalog/*.md<br/>dihasilkan"]
    API --> Mock["bun run ssk:mock"]
    Doc["dokumen naratif ini"] -.menjelaskan.-> Spec
```

Diagram menunjukkan bahwa spesifikasi dan kontrak adalah sumber, sedangkan katalog dan mock dihasilkan dari keduanya.

- Sunting `spec/` dan `kontrak/`, lalu jalankan `bun run ssk:spec`.
- `bun run ssk:spec:check` gagal bila ada kebutuhan tanpa layar, tabel, izin, operasi, atau tes, dan bila katalog basi.
- Katalog: [organisasi](katalog/organisasi.md), [kebutuhan](katalog/kebutuhan.md), [telusur](katalog/telusur.md), [model data](katalog/model-data.md), [akses](katalog/akses.md), [API](katalog/api.md).

## Bahasa

Dokumen di direktori ini hanya berbahasa Indonesia karena pembacanya pegawai dinas. Kode, skema, dan nama teknis berbahasa Inggris. Alasannya ada di [ADR-SSK-0002](adr/0002-satu-modul-dan-pita-migrasi.md).

## Changelog

### 2026-12-18 - v0.3.0

- Baris tautan ke [runbook-operasi.md](runbook-operasi.md) (S1/26).

### 2026-12-18 - v0.2.4

- Tautan ke hasil uji beban dan pemakaian di ponsel (S1/23).

### 2026-12-18 - v0.2.3

- Tautan ke daftar penyimpangan hulu.

### 2026-12-17 - v0.2.2

- Tautan ke draf surat dan catatan riset peraturan.

### 2026-12-17 - v0.2.1

- Baris tautan ke [penerapan.md](penerapan.md).

### 2026-12-16 - v0.2.0

- Baris tautan ke [buku-tamu.md](buku-tamu.md).

### 2026-12-16 - v0.1.2

- Menambah tautan ke bahan riset [K/01](riset/k01-pengukuran-st-manual.md) dan [K/02](riset/k02-bahan-uji-usabilitas.md).

### 2026-12-15 - v0.1.1

- Menambah baris tautan ke [modul-tenant.md](modul-tenant.md).

### 2026-12-15 - v0.1.0

- Versi awal.
