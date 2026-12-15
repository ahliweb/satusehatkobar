# Model ancaman

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 3: model ancaman awal slice S1, diperiksa ulang setelah kontrak API tersedia.`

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
```

Diagram menunjukkan tujuh aliran yang diperiksa; setiap ancaman di bawah menyebut aliran tempatnya muncul.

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

Tinjauan oleh orang lain adalah syarat Gerbang 9.

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal dengan 13 ancaman.
