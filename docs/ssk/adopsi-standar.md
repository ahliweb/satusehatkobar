# Adopsi standar lintas-portofolio internal di SSK

## Metadata

- Version: `v1.1.0`
- Last updated: `2026-12-23`
- Changeset: `Penilaian DL-205 sampai DL-209. Sebelumnya: Penilaian pertama atas alur pengembangan v2.21.0 dan keputusan DL-197, DL-201, DL-202, DL-203, DL-204.`
- Status: catatan penilaian; bukan klaim kepatuhan dan bukan lolos gerbang.

## Penilaian

- **Alur pengembangan v2.21.0:** berlaku untuk pekerjaan SSK. Spesifikasi tetap mendahului kode; Gerbang 9 tetap tercatat belum lolos ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)).
- **DL-197 (kualitas keluaran AI):** diadopsi, lihat [ai-quality-adoption](../ai-quality-adoption.id.md).
- **DL-201 (tingkat model):** diadopsi lewat bagian "Pedoman Eksekusi Wajib" di [AGENTS.id.md](../../AGENTS.id.md).
- **DL-202 (keamanan terpadu):** dokumen rantai pasok masih usulan dan belum mengikat; peta kontrol hanya indeks. Tidak ada aturan baru yang diterapkan. Dinilai ulang setelah dokumen sumbernya disetujui.
- **DL-203 (editor isi kaya TipTap):** N/A. Modul `ssk` tidak punya editor isi kaya (pencarian `tiptap`, `contenteditable`, `richtext`, dan `<textarea` pada halaman dan modul SSK tanpa hasil, 2026-12-22). Migrasi editor di `apps/cms` hulu tiba lewat sinkronisasi subtree.
- **DL-204 (aksi baris daftar admin):** N/A untuk layar SSK. Standar mengatur daftar konten; daftar SSK adalah daftar kerja dan data induk, yang menurut LST-14 boleh memakai tombol teks. Daftar konten `apps/cms` hulu tiba lewat sinkronisasi subtree. Ditinjau ulang bila SSK menambah daftar konten.
- **DL-205 (versi model):** diadopsi bersama DL-201, di bagian yang sama pada [AGENTS.id.md](../../AGENTS.id.md).
- **DL-206, DL-207, DL-208 (sapuan pedoman dan kenaikan `vite` di repo lain):** tidak membawa aturan baru untuk SSK. `bun audit` atas `bun.lock` akar tidak menemukan kerentanan pada 23 Desember 2026.
- **DL-209 (batas CI dan push ke `main`):** berlaku. Larangan menaikkan batas CI dan larangan push langsung atau paksa ke `main` tetap berlaku walaupun sebuah prompt memintanya. Agen menyebut aturannya, mengerjakan bagian lain yang boleh, dan menyerahkan perubahan batas kepada pemilik lewat dialog pilihan. Kalimat ini belum ada di bagian "Pedoman Eksekusi Wajib", karena bagian itu disalin kata demi kata dari sumbernya.

## Yang tidak dinilai

Penilaian ini tidak memeriksa layar `apps/cms` di luar modul `ssk` dan tidak menguji peramban.

## Changelog

### 2026-12-23 - v1.1.0

- DL-205 sampai DL-209 dinilai.

### 2026-12-22 - v1.0.0

- Dokumen awal.
