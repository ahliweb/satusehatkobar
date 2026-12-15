# Algoritma domain

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 7: aturan status, alur, nomor, bentrok, dan biaya slice S1.`

Spesifikasi lengkap (status, syarat, invarian) wajib di sini karena slice S1 menyangkut uang, perubahan status, dan konkurensi. Kode galat mengikuti `kontrak/openapi.yaml`.

### ALG-001 Status agenda

| Dari | Peristiwa | Syarat | Ke |
| --- | --- | --- | --- |
| - | buat | pembuat anggota unit | draft |
| draft | ajukan | isian wajib lengkap | proposed |
| proposed | konfirmasi | pejabat unit yang berlaku, bukan pembuat | confirmed |
| proposed | kembalikan | pejabat unit, alasan diisi | draft |
| draft, proposed, confirmed | batalkan | tidak ada ST aktif, alasan diisi | cancelled |
| confirmed | selesai | waktu selesai sudah lewat | completed |

**Invarian:** agenda `cancelled` dan `completed` tidak berubah lagi. ST hanya dapat dibuat dari `confirmed`. ST aktif berarti status selain `rejected`, `cancelled`, dan `revoked`.

### ALG-002 Status Surat Tugas

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> in_review: ajukan
    in_review --> returned: kembalikan
    returned --> in_review: ajukan ulang, putaran + 1
    in_review --> approved: langkah akhir disetujui
    in_review --> rejected: tolak
    draft --> cancelled: batalkan
    in_review --> cancelled: batalkan
    returned --> cancelled: batalkan
    approved --> cancelled: batalkan
    approved --> issued: terbitkan
    issued --> signed: pindaian ST lolos pemindaian
    issued --> revoked: cabut
    signed --> revoked: cabut
```

Diagram menunjukkan bahwa ST yang sudah terbit tidak dapat dibatalkan, hanya dicabut oleh pejabat akhir.

**Invarian**

1. Isi hanya dapat diubah pada `draft` dan `returned`.
2. Setiap pengajuan membuat tepat satu putaran dengan SHA-256 dari JSON kanonis isinya.
3. ST tidak dapat mencapai `approved` tanpa keputusan setuju pada langkah `is_final` di putaran berjalan.
4. ST tidak dapat mencapai `issued` tanpa nomor.
5. Mencabut dokumen ST mencabut semua SPD-nya dalam transaksi yang sama.

**Sidik jari:** kunci JSON diurutkan, angka uang berupa string, tanpa spasi, UTF-8 NFC. Uji memakai vektor tetap supaya dua implementasi tidak menyimpang.

**Transaksi:** baris ST dikunci `FOR UPDATE`, versi dibandingkan, lalu putaran, langkah, peristiwa, dan audit ditulis bersama. Salah satu gagal berarti semua batal.

### ALG-003 Menyusun dan menjalankan langkah

Masukan: kebijakan terbit untuk tingkat organisasi dengan `effective_from` terbesar yang tidak melewati hari ini, unit pembuat, dan ada tidaknya biaya.

1. Salin langkah kebijakan menjadi langkah putaran, sesuai urutan.
2. Tentukan unit tiap langkah: `own_unit`, `parent_unit`, atau `institution`.
3. Langkah `has_cost` pada ST tanpa biaya menjadi `skipped` dengan alasan `no_cost`.
4. Untuk setiap langkah lain, cari pejabat yang berlaku. Plt dan Plh mendahului definitif.
5. Keluarkan pembuat dan semua pelaksana. Bila tidak ada yang tersisa, tolak dengan `NO_ELIGIBLE_APPROVER`.
6. Buka langkah pertama yang tidak dilewati.

Pada setiap keputusan, pemegang jabatan diperiksa **lagi**, karena pejabat dapat berganti di antara pengajuan dan keputusan.

| Kasus | Biaya | Pelaksana | Hasil |
| --- | --- | --- | --- |
| Dinas, biasa | ya | staf | kepala bidang, sekretaris, keuangan, kepala dinas |
| Dinas, tanpa biaya | tidak | staf | kepala bidang, sekretaris, keuangan dilewati, kepala dinas |
| Kepala bidang bertugas | ya | kepala bidang | langkah 1 butuh Plh; tanpa Plh pengajuan ditolak |
| Puskesmas | ya | staf | kepala TU, keuangan, kepala puskesmas |
| Kepala puskesmas bertugas | ya | kepala puskesmas | belum diputuskan (OD-06) |

Susunan langkah di tabel adalah data awal usulan, bukan aturan kode (OD-02).

**Invarian:** paling banyak satu langkah `open` per putaran; satu keputusan per langkah; satu orang paling banyak satu keputusan per putaran. Dua keputusan bersamaan diselesaikan kunci baris langkah: yang kedua mendapat 409.

### ALG-004 Nomor surat

Dalam transaksi penerbitan:

1. Pastikan ST `approved` dan templat terbit tersedia.
2. Kunci baris pencacah `(unit, jenis, tahun)`; buat bila belum ada.
3. Naikkan `last_value`, susun nomor menurut pola, dan catat di buku nomor.
4. Untuk SPD, ulangi per pelaksana menurut `sort_no`.
5. Bekukan cuplikan, hitung sidik jari, dan simpan dokumen.

Bila transaksi gagal, pencacah ikut batal sehingga tidak ada nomor yang hilang. Pencabutan mengubah status nomor menjadi `void` dan tidak menurunkan pencacah. Tahun mengikuti tanggal WIB saat terbit.

Pola resmi belum diketahui (OD-03). Contoh di dokumen dan prototipe berawalan `CONTOH/` supaya tidak disangka nomor sah.

### ALG-005 Bentrok penugasan

Dua rentang tanggal tertutup bentrok bila `a.mulai <= b.selesai` dan `b.mulai <= a.selesai`, untuk pegawai yang sama dan dua ST yang berbeda. Yang dihitung hanya ST yang sudah pernah diajukan dan belum ditolak, dibatalkan, atau dicabut. Draf yang belum diajukan tidak memblokir siapa pun.

| ST pertama | ST kedua | Akibat |
| --- | --- | --- |
| berbiaya | berbiaya | tolak, `MEMBER_CONFLICT` |
| berbiaya | tidak | peringatan di tinjauan |
| tidak | berbiaya | peringatan di tinjauan |
| tidak | tidak | peringatan di tinjauan |

Tanggal yang bersentuhan dihitung bentrok: ST tanggal 12 sampai 14 bentrok dengan ST yang mulai tanggal 14. Kebijakan daerah mungkin membolehkan rangkaian seperti itu (OD-08).

**Konkurensi:** pengajuan mengambil kunci advisori per pegawai secara berurutan menurut ID sebelum memeriksa, sehingga dua ST yang diajukan bersamaan tidak sama-sama lolos.

### ALG-006 Biaya

- `jumlah = round(volume x harga satuan, 2)`, dihitung kolom `GENERATED` di database.
- Total adalah penjumlahan jumlah baris. Tidak ada pembulatan kedua.
- Nilai yang tidak sesuai pola `^\d{1,12}\.\d{2}$` ditolak. Angka pecahan biner tidak pernah dipakai.
- `has_cost` benar bila ada baris dengan jumlah lebih dari nol.

| Volume | Harga satuan | Jumlah |
| --- | --- | --- |
| 3.00 | 100000.00 | 300000.00 |
| 1.00 | 250000.00 | 250000.00 |
| 0.33 | 100.01 | 33.00 |

Baris ketiga memastikan pembulatan: 33,0033 menjadi 33,00.

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
