🇮🇩 Bahasa Indonesia · 🇬🇧 [English (source)](ai-quality-adoption.md)

<!-- i18n-source-hash: sha256:35cff1bdaca7efa902170eac8d2500b8aad9212c3be33a9768d90285f1652875 -->

# Kualitas keluaran AI (anti-slop) di Satu Sehat Kobar

## Metadata

- Version: `v1.0.0`
- Last updated: `2026-12-21`
- Changeset: `Mengadopsi aturan pemilik tentang kualitas keluaran AI untuk pekerjaan antarmuka dan teks publik (DL-197) sebagai dokumen repositori.`

## Lingkup dan wewenang

Dokumen ini menerapkan aturan lintas-portofolio pemilik tentang kualitas keluaran AI di repositori ini. Ia tidak memberi izin baru dan tidak menggantikan apa pun: [`AGENTS.md`](../AGENTS.id.md), spesifikasi di [`ssk/spec/`](ssk/README.md), design token, dan kontrol keamanan menang atasnya. Tinjauan model atas pekerjaannya sendiri bukan persetujuan independen dan tidak menggantikan Gerbang 9, Gerbang 15, atau review manusia.

## Kapan berlaku

Wajib untuk setiap perubahan yang membuat atau mengubah:

- layar, komponen, atau gaya di `apps/cms` (layar admin dan tata letak seluler modul SSK) atau `apps/storefront`;
- teks publik atau teks yang dibaca pengguna, termasuk halaman buku tamu dan setiap pesan yang dibaca pengguna;
- prototipe di `design/prototype/` atau spesifikasi visual di `docs/ssk/`.

Ditandai **N/A dengan alasan tertulis di PR** untuk pekerjaan backend murni, migrasi, pipeline data, infrastruktur, slice headless tanpa layar, dan perubahan hanya-uji. Komentar yang ikut berubah di PR semacam itu tidak memicu kewajiban ini.

## Yang diperiksa

1. **Arah.** Sebut pengguna, tugas, kriteria penerimaan, dan lebar layar sasaran. Bila belum ada arah yang disepakati, tandai pekerjaan sebagai draf desain dan jangan membuat klaim siap rilis.
2. **Keadaan nyata.** Keadaan memuat, galat, kosong, izin ditolak, dan berhasil ada dan dapat dicapai. Tanpa statistik palsu, kontrol palsu, jalan buntu, atau klaim tempelan. Kontrol yang ditolak API tidak ditampilkan sebagai tersedia, dan menyembunyikannya tetap tidak melindungi apa pun.
3. **Aksesibilitas.** Urutan keyboard dan fokus, label, kontras, zoom dan reflow, serta semantik pembaca layar, terhadap WCAG 2.2 AA. Periksa lebar seluler yang sudah diuji repositori (360 px) dan lebar yang disentuh perubahan.
4. **Teks.** Setiap angka, klaim, dan kutipan dicek terhadap spesifikasi. Tanpa testimoni, nama resmi, tanggal, atau ambang yang dikarang (aturan di `AGENTS.md` tentang nilai yang belum diputuskan berlaku). Ajakan bertindak menuju tujuan yang nyata.
5. **Keaslian.** Desain rujukan hanya diukur jarak, huruf, dan perilakunya; tidak ada merek, aset, atau ekspresi terlindungi yang disalin.
6. **Pemeriksaan repositori.** Jalankan lint, uji, build, dan pemeriksaan aksesibilitas serta seluler yang berlaku di repositori ini. Jangan menambah alat untuk keperluan ini dan jangan melemahkan pemeriksaan.

## Delivery record

PR yang memerlukannya menambahkan catatan singkat di badannya: untuk tiap butir yang berlaku, **PASS**, **FAIL**, **NOT RUN**, atau **N/A**, beserta perintah atau jalur yang menjadi buktinya. **FAIL** atau **NOT RUN** pada butir wajib memblokir kesiapan; **N/A** butuh alasan. Jangan menulis PASS untuk pemeriksaan yang tidak dijalankan.

## Sumber dan lisensi

Hanya konsep yang diadopsi; tidak ada kode, skill, atau teks yang diimpor. Sumber konsepnya adalah proyek [Anti-Slop](https://github.com/miqdadbadjuber/anti-slop) berlisensi MIT. Standar disebut sebagai rujukan saja, tanpa klaim sertifikasi atau kesesuaian: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) dan [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/).

## Changelog

### 2026-12-21 - v1.0.0

- Versi pertama: adopsi aturan kualitas keluaran AI untuk pekerjaan antarmuka dan teks publik.
