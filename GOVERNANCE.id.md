🇮🇩 Bahasa Indonesia · 🇬🇧 [English (source)](GOVERNANCE.md)

<!-- i18n-source-hash: sha256:00d0bae4dd188f4056f7fed4a4affddc9229c17da4ebf6c1be7d6d89d63b2a94 -->

# Governance

## Prinsip yang mengikat setiap keputusan

**Aplikasi ini menerbitkan surat resmi dan mencatat siapa yang menyetujui belanja publik.** Cacat di sini dapat mencantumkan nama pada perjalanan yang salah, memberi satu nomor pada dua surat, atau membiarkan seseorang menyetujui perjalanannya sendiri. Setiap keputusan dinilai terhadap itu.

Konsekuensinya:

- Aturan baru membawa pemeriksanya sendiri bila memungkinkan. Aturan yang hanya ditulis adalah aturan yang akan luntur, dan yang paling berbahaya adalah yang tampak terjaga padahal tidak.
- Aturan resmi dirujuk, bukan ditebak. Bentuk surat, pola nomor, penyetuju, atau masa simpan yang tidak dapat dilacak ke peraturan atau keputusan tercatat adalah keputusan terbuka ([`docs/ssk/keputusan-terbuka.md`](docs/ssk/keputusan-terbuka.md)).
- Sebuah gerbang dilonggarkan hanya lewat keputusan yang disengaja dan tercatat — tidak pernah diam-diam, demi membuat CI hijau.

## Peran

| Peran | Wewenang |
| --- | --- |
| **Pemilik** (`ahliweb`) | Menyetujui merge dan rilis, memutuskan Gerbang 9 dan 15, menyelesaikan keputusan terbuka atau membawanya ke dinas |
| **Kontributor** | Mengusulkan perubahan pada kode atau dokumentasi repo ini, beserta alasannya dan (bila memungkinkan) pemeriksanya |
| **Penerjemah** | Mengisi dan menyunting cermin Indonesia dokumen governance |
| **Agen AI** | Boleh melakukan apa pun yang diizinkan [`AGENTS.md`](AGENTS.id.md). Tidak pernah menyetujui, menandatangani, atau melakukan merge |

Peran di dalam `apps/cms` untuk kemampuan generiknya sendiri — admission modul, kebijakan RBAC/ABAC — mengikuti governance `awcms` sendiri sebagaimana dibawa di `apps/cms/GOVERNANCE.md`; dokumen ini mengatur Satu Sehat Kobar sebagai repositori, bukan otoritas desain internal `awcms` sendiri.

## Mencatat sebuah keputusan

Keputusan produk dicatat sebagai `ADR-SSK-nnnn` di [`docs/ssk/adr/`](docs/ssk/adr/README.md). Statusnya Diusulkan sampai pemilik menerimanya. Catatan di [`docs/adr/`](docs/adr/README.id.md) diwarisi dari template: isinya menjelaskan platform dan tidak dinomori ulang di sini.

Keputusan yang menjadi wewenang dinas dicantumkan dulu di [`docs/ssk/keputusan-terbuka.md`](docs/ssk/keputusan-terbuka.md) dan tetap di sana beserta hasilnya, pemutusnya, dan tanggalnya.

Sebuah changeset saja cukup untuk perbaikan bug, perubahan gaya, komponen baru yang mengikuti kontrak yang sudah ada, atau pembaruan dependency rutin.

## Alur keputusan

```mermaid
flowchart TD
  Proposal["Usulan perubahan"] --> Branch["Branch dari main"]
  Branch --> Gates["bun test + audit:dokumen/rilis/translation hijau"]
  Gates --> Review["Review maintainer"]
  Review --> MergeCommit["Merge commit — satu-satunya metode yang ditawarkan GitHub di seluruh repo"]
  MergeCommit --> Changeset["Changeset, bila publik/struktural"]
  Changeset --> Due{"Backlog jatuh tempo? (audit:rilis)"}
  Due -->|Ya| Release["bun run release"]
  Due -->|Tidak| Done["Selesai"]
```

## Perubahan yang tidak boleh dilakukan sendirian

Yang berikut selalu butuh keputusan maintainer yang tercatat, sekecil apa pun perubahannya tampak:

- Memulai kode fitur SSK sebelum Gerbang 9, atau merilis sebelum Gerbang 15.
- Meng-merge PR `git subtree pull` dengan cara selain merge commit — riwayat yang dibutuhkan sinkronisasi berikutnya akan hilang.
- Melonggarkan sebuah gerbang demi membuat CI hijau. Bila aturannya memang salah, ubah dengan sengaja, sertakan alasannya, dan catat kenapa di PR.
- Menyunting sumber `apps/cms` dengan cara yang besar kemungkinan akan bentrok dengan atau diam-diam ditimpa oleh `git subtree pull` berikutnya, alih-alih mengontribusikan perubahannya ke upstream lebih dulu.

## Rilis

Wewenang maintainer, dijalankan lewat `bun run release` (lihat [`tools/rilis.mjs`](tools/rilis.mjs)) begitu `bun run audit:rilis` menunjukkan backlog `.changesets/` yang menunggu sudah jatuh tempo. Apa arti `bump` tiap changeset dan format tag-nya: [`.changesets/README.md`](.changesets/README.md).
