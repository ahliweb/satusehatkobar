# ADR-SSK-0007: Leg CI template dimatikan

- Status: Diusulkan
- Tanggal: 2026-12-15

## Keputusan

`DISABLED_LEG_GROUPS` di `tools/ci/derived-product.ts` berisi `template`. Empat leg `local-ci/template-*` tidak berjalan; delapan leg lain tetap.

## Alasan

Leg itu menguji bahwa `template:init` dapat membuat aplikasi baru dari repo ini. SSK adalah aplikasi turunan, bukan template. Template sendiri menyediakan pengaturan ini untuk keperluan tersebut.

## Akibat

Bila proteksi cabang diaktifkan, daftar pemeriksaan wajibnya delapan, bukan dua belas. Leg keamanan dan `check-cms` tidak boleh dimatikan.
