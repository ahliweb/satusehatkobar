# ADR-SSK-0002: Satu modul, pita migrasi, dan bahasa dokumen

- Status: Diusulkan
- Tanggal: 2026-12-15

## Keputusan

1. Seluruh fitur SSK berada di satu modul aditif `ssk` di `apps/cms/src/modules/`. Modul hulu tidak diubah.
2. Tabel berawalan `awcms_ssk_`. Rute berada di `/api/v1/ssk`.
3. Migrasi memakai pita `9000` sampai `9999`. Saat ADR ini ditulis, nomor tertinggi di luar pita ini `1070`, sehingga pita itu jauh dari nomor hulu maupun commerce.
4. Setiap tabel memakai `FORCE ROW LEVEL SECURITY`.
5. Dokumen di `docs/ssk/` hanya berbahasa Indonesia, dikecualikan dari kewajiban cermin dua bahasa. Kode tetap berbahasa Inggris.

## Alasan

- Satu modul cukup: agenda, ST, dan dokumen berubah dalam transaksi yang sama. Memecahnya menambah kontrak antarmodul tanpa pemilik yang berbeda.
- Pembaca dokumen produk adalah pegawai dinas. Cermin berbahasa Inggris akan basi tanpa pembaca.

## Akibat

- `apps/cms/tests/commerce-migrations-range.test.ts` mencadangkan nomor di atas 900 untuk commerce. Uji itu mengenal pita SSK sejak issue S1/01: batas atas commerce menjadi 8999, berkas SSK harus 9000 sampai 9999, dan tidak ada berkas lain di 9000 ke atas. Perubahan itu penyimpangan lokal yang dicatat.
- Pengecualian bahasa berada di `packages/gerbang/lib/docs-i18n-checks.mjs` sebagai satu konstanta. Menghapusnya mengembalikan aturan dua bahasa.
