# Adopsi standar lintas-portofolio internal di SSK

## Metadata

- Version: `v1.3.0`
- Last updated: `2026-12-24`
- Changeset: `Penilaian DL-210 sampai DL-224, dan bagian "Pedoman Eksekusi Wajib" naik ke v1.22.0. Sebelumnya: Penilaian DL-190 dan DL-191 (validasi dan sanitasi masukan). Sebelumnya: Penilaian DL-205 sampai DL-209. Sebelumnya: Penilaian pertama atas alur pengembangan v2.21.0 dan keputusan DL-197, DL-201, DL-202, DL-203, DL-204.`
- Status: catatan penilaian; bukan klaim kepatuhan dan bukan lolos gerbang.

## Penilaian

- **Alur pengembangan v2.21.0:** berlaku untuk pekerjaan SSK. Spesifikasi tetap mendahului kode; Gerbang 9 tetap tercatat belum lolos ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)).
- **DL-190 dan DL-191 (validasi dan sanitasi masukan):** aturan Unicode dan karakter tak terlihatnya diterapkan pada semua teks isian S1 ([ALG-013](algoritma.md), REQ-081, #276). Satu pemeriksa dipakai semua tulis, semua kata kunci, dan rencana bootstrap, dan teks yang ditempel dibersihkan di depan penulisnya. Huruf yang mirip antaraksara tidak dideteksi; itu sisa risiko THR-029. Bagian lain standar itu, misalnya katalog jenis isian, belum dinilai satu per satu. Layar platform di luar modul `ssk` mengikuti hulu.
- **DL-197 (kualitas keluaran AI):** diadopsi, lihat [ai-quality-adoption](../ai-quality-adoption.id.md).
- **DL-201 (tingkat model):** diadopsi lewat bagian "Pedoman Eksekusi Wajib" di [AGENTS.id.md](../../AGENTS.id.md).
- **DL-202 (keamanan terpadu):** dokumen rantai pasok masih usulan dan belum mengikat; peta kontrol hanya indeks. Tidak ada aturan baru yang diterapkan. Dinilai ulang setelah dokumen sumbernya disetujui.
- **DL-203 (editor isi kaya TipTap):** N/A. Modul `ssk` tidak punya editor isi kaya (pencarian `tiptap`, `contenteditable`, `richtext`, dan `<textarea` pada halaman dan modul SSK tanpa hasil, 2026-12-22). Migrasi editor di `apps/cms` hulu tiba lewat sinkronisasi subtree.
- **DL-204 (aksi baris daftar admin):** N/A untuk layar SSK. Standar mengatur daftar konten; daftar SSK adalah daftar kerja dan data induk, yang menurut LST-14 boleh memakai tombol teks. Daftar konten `apps/cms` hulu tiba lewat sinkronisasi subtree. Ditinjau ulang bila SSK menambah daftar konten.
- **DL-205 (versi model):** diadopsi bersama DL-201, di bagian yang sama pada [AGENTS.id.md](../../AGENTS.id.md).
- **DL-206, DL-207, DL-208 (sapuan pedoman dan kenaikan `vite` di repo lain):** tidak membawa aturan baru untuk SSK. `bun audit` atas `bun.lock` akar tidak menemukan kerentanan pada 23 Desember 2026.
- **DL-209 (batas CI dan push ke `main`):** berlaku. Larangan menaikkan batas CI dan larangan push langsung atau paksa ke `main` tetap berlaku walaupun sebuah prompt memintanya. Kalimatnya kini ada di EKS-11 dan EKS-22 di bagian "Pedoman Eksekusi Wajib" pada [AGENTS.id.md](../../AGENTS.id.md) (v1.22.0).
- **DL-211 (baris penilaian model):** diadopsi bersama v1.22.0 bagian yang sama. Baris itu ditulis di pesan pertama sebuah pekerjaan, sebelum berkas pertamanya diubah.
- **DL-210, DL-212, DL-213 (merge, arsip, dan runner di repo lain):** tidak membawa aturan baru untuk SSK.
- **DL-214 (nama Inggris untuk alat keamanan CI):** belum berlaku di sini. Skrip di `tools/ci/l1/` berasal dari templat dan berganti nama saat templat menggantinya.
- **DL-216 (satu nama baku per mesin):** diadopsi bersama v1.22.0 bagian yang sama. Agen memeriksa mesin tempatnya berjalan sebelum memilih aturan CI: gerbang CPU laptop hanya berlaku di laptop, sedangkan server kerja membagi tempat untuk run berat.
- **DL-218 (biaya satu repo dihitung satu kali):** dicatat terpusat; repo ini tidak menyimpan rekap biaya.
- **DL-215, DL-217, DL-219 sampai DL-222, dan DL-224 (penggabungan di repo lain, jadwal pencatatan biaya, avatar video, cadangan, panel kuota):** tidak membawa aturan baru untuk SSK.
- **DL-223 (laptop ikut mengerjakan job GitHub):** N/A. Repo ini tidak menjalankan GitHub Actions; leg `local-ci/*` berjalan di server kerja.

## Yang tidak dinilai

Penilaian ini tidak memeriksa layar `apps/cms` di luar modul `ssk` dan tidak menguji peramban.

## Changelog

### 2026-12-24 - v1.3.0

- DL-210 sampai DL-224 dinilai.
- Bagian "Pedoman Eksekusi Wajib" naik dari v1.19.0 ke v1.22.0, disalin kata demi kata.

### 2026-12-24 - v1.2.0

- DL-190 dan DL-191 dinilai; bagian teksnya diterapkan bersama #276.

### 2026-12-23 - v1.1.0

- DL-205 sampai DL-209 dinilai.

### 2026-12-22 - v1.0.0

- Dokumen awal.
