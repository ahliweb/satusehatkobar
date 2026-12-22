# ADR-SSK-0016: Ekspor keluar memuat biaya dan NIP lengkap

- Status: Diterima (pemilik, 2026-12-22: pilihan B)
- Tanggal: 2026-12-22
- Melaksanakan: OD-27 (pemilik, 2026-12-21)

## Konteks

`sql/9026` menutup `awcms_ssk_duty_order_cost_lines` dan `awcms_ssk_duty_order_round_parts` bagi peran `awcms_worker`, dan ekspor menyamarkan NIP di cuplikan. OD-27 memutuskan sebaliknya: ekspor membawa biaya dan NIP lengkap. REQ-034 dan REQ-035 membatasi siapa yang melihat keduanya di aplikasi.

## Pilihan

- **A. Memberi `awcms_worker` hak baca atas dua tabel itu.**
- **B. Peran basis data khusus ekspor** dengan DSN sendiri; `awcms_worker` tetap tidak bisa membaca biaya.
- **C. Ekspor dijalankan sebagai permintaan pengguna** berizin lewat `awcms_app`.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Migrasi paling kecil | Satu peran dan DSN tambahan | Perlu layar dan alur baru |
| Keamanan | Semua pekerjaan latar dapat membaca biaya | Hanya pekerjaan ekspor | Terikat pada orang dan izinnya |
| Performa | Sama | Sama | Berat untuk permintaan web |
| Kemudahan perawatan | Paling mudah | Sedang | Paling rumit |
| Skalabilitas | Baik | Baik | Kurang |
| Aksesibilitas | Tidak relevan | Tidak relevan | Perlu layar yang dapat diakses |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| UI/UX | Tidak berubah | Tidak berubah | Layar baru |
| Kompatibilitas | Pola yang ada | Pola peran khusus platform | Pola permintaan |
| Kompleksitas operasional | Rendah | Satu rahasia tambahan | Sedang |
| Jangka panjang | Hak melebar diam-diam | Batas jelas | Paling dapat diaudit |

## Keputusan

Pilihan B. Peran ekspor hanya mendapat `SELECT` per kolom atas tabel SSK dan `INSERT` baris audit, serta tunduk pada isolasi tenant. `awcms_worker` tidak bertambah haknya.

Sumber NIP lengkap adalah `content_snapshot` dokumen tanpa penyamaran dan bagian `identities` pada `round_parts`. Surat yang belum pernah diajukan tidak membawa NIP. `awcms_ssk_staff_positions` tetap tertutup.

## Syarat sebelum kode

1. **Kebijakan scope biaya.** `GRANT SELECT` saja tidak cukup: kebijakan RESTRICTIVE pada `cost_lines` dan `round_parts` berlaku untuk semua peran dan menuntut aktor, sehingga peran baru membaca nol baris tanpa galat. Migrasi membatasi kedua kebijakan itu ke `awcms_app, awcms_worker`, bukan `awcms_app` saja, supaya dinding kedua bagi worker tetap ada. Pekerjaan tidak boleh mengakali dengan menyetel `ssk.actor_id`.
2. **Peran baru.** `NOLOGIN`, tanpa `SUPERUSER` dan `BYPASSRLS`; hak baca sempit atas tenant; `INSERT` audit per kolom dengan kebijakan RESTRICTIVE; klien basis data sendiri tanpa jalur mundur; dijalankan sebagai pekerjaan berperan khusus, dengan matriks kesiapan keamanan sendiri. Daftar kolom worker dipisah dari daftar ekspor, supaya pemeriksaan tidak menuntut hak biaya bagi worker.
3. **Hak worker dipersempit** pada kolom yang hanya dipakai ekspor, termasuk `content_snapshot` dokumen, tanpa mencabut yang dipakai metrik.
4. **Pelaku tercatat (REQ-036).** Ekspor menuntut ID pengguna operator yang sah pada tenant itu, mencatatnya di audit, dan menolak bila kosong.
5. **REQ-034 dan REQ-035** diberi pengecualian tertulis untuk ekspor keluar.
6. **Format ekspor** naik ke versi 2 dan versi 1 tetap dapat diverifikasi.
7. **Uji:** jumlah baris biaya di ekspor sama dengan sumber dan lebih dari nol; worker tetap ditolak; GUC tenant lain tidak melihat baris tenant ini.

Risiko sisa: pemegang DSN peran ekspor dapat menyetel GUC tenant mana pun.

## Diputuskan 2026-12-22 (pemilik)

- Yang menjalankan ekspor: admin sistem yang ditunjuk; ID penggunanya dicatat di audit.
- Salinan: volume terenkripsi offline milik instansi, dibuka hanya oleh penanggung jawab ekspor, tidak ditinggal di server.
- Lama simpan: 30 hari lalu dimusnahkan, kecuali jadwal retensi arsip instansi lebih panjang (belum diperiksa).

Nama orang yang ditunjuk dicatat instansi di luar repo ini.

## Akibat

- Migrasi baru `sql/9027`; `sql/9026` tidak diubah.
- Folder ekspor setara arsip kepegawaian dan keuangan: siapa pun yang memegangnya melihat semuanya, di luar pembatasan aplikasi. Operator menyimpannya di volume terenkripsi.
- Peran ekspor dikirim `NOLOGIN`. Operator membukanya untuk satu ekspor dan menutupnya sesudahnya ([penerapan.md](../penerapan.md) bagian 14).
- Surat atau putaran yang isinya berbeda dari sidik jari tercatatnya membuat ekspor berstatus `partial`, bukan gagal, supaya satu baris yang rusak tidak menghentikan rencana keluar.
