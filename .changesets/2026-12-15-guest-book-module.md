---
bump: patch
type: docs
impact: internal
---

# Specify a guest book for every unit, with QR self check-in and an optional point password

The owner asked for a guest book (buku tamu) usable at every level of the health office, with at least the columns of the paper book in use: No., Hari/Tanggal, Waktu Datang, Nama Tamu, Instansi/Asal, Jabatan, Nomor HP/WA, Keperluan/Kegiatan, Pejabat/Pegawai yang Dituju, Waktu Pulang and Tanda Tangan. Guests may also fill it in themselves by scanning a QR code, behind a point password that an admin turns on or off. This is slice T1 as specification, contract and prototype only; no feature code, because the slice waits for Gate 9.

- `docs/ssk/buku-tamu.md` describes the module; the spec gains CAP-15, REQ-064 to REQ-073, four `awcms_ssk_guest*` tables, the roles `petugas_tamu` and `tamu`, 13 permissions, SOD-10 and SOD-11, and screens UI-20 to UI-24.
- The contract gains 18 operations under the tag Buku tamu, a `guestSession` cookie scheme for the QR routes under `/api/v1/ssk/guest/`, and one event that carries identifiers only.
- THR-024 to THR-027, ALG-012 and DPIA-003 cover forged QR entries, the shared password, and the guests' phone numbers and signatures. OD-21 to OD-24 are reserved in `buku-tamu.md`.
- `tools/ssk/lib.ts` now refuses a `tamu` permission shared with another role or used outside `/guest/` routes; `tests/ssk-spec.test.mjs` proves it.
- The prototype gains the daily list, the staff entry, the QR guest page with the on/off password, QR rotation, the recap and an A4 print view, with the UXT-011 and UXT-012 steps in `tools/ssk/check-prototype.mjs`.
