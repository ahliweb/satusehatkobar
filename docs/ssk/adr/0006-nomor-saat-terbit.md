# ADR-SSK-0006: Nomor diberikan saat terbit

- Status: Diusulkan
- Tanggal: 2026-12-15

## Keputusan

Nomor surat dialokasikan di dalam transaksi penerbitan, dari pencacah per unit, jenis, dan tahun. Nomor dokumen yang dicabut tetap di buku nomor dengan status batal dan tidak dipakai ulang. Sebelum terbit, ST hanya punya kode pelacakan acak.

## Alasan

- Nomor saat pengajuan membuat ST yang ditolak meninggalkan lubang di buku.
- Nomor yang dapat dipakai ulang membuat dua surat berbeda bernomor sama.
- Kode pelacakan acak tidak mengungkap jumlah surat dan tidak dapat disangka nomor resmi.

## Akibat

- Penerbitan oleh unit dan jenis yang sama berjalan bergantian. Pada volume usulan hal ini tidak terasa.
- Lembaga di jalur SRIKANDI tidak memakai pencacah ST. Nomornya dicatat operator dan tetap melewati buku nomor serta batasan uniknya ([ADR-SSK-0012](0012-jalur-naskah-dan-adaptor-srikandi.md)).
