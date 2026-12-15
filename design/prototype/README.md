# Prototipe Satu Sehat Kobar

Buka `index.html` di peramban. Tidak perlu jaringan atau server. Semua nama, nomor, dan angka adalah contoh, dan perubahan hilang saat halaman dimuat ulang.

- **Lihat sebagai** mengganti peran: pemohon, kepala bidang, sekretaris, keuangan, kepala dinas, operator surat, admin, auditor.
- **Keadaan** menampilkan daftar saat memuat atau gagal.
- **Ulangi dari awal** mengembalikan data contoh sebelum peserta berikutnya.

Tugas untuk peserta ada di [rencana uji usabilitas](../../docs/ssk/ux.md).

## Mengubah prototipe

| Berkas | Isi |
| --- | --- |
| `design/prototype/src/rules.js` | Aturan bisnis menurut [algoritma.md](../../docs/ssk/algoritma.md) |
| `design/prototype/src/data.js` | Data contoh |
| `design/prototype/src/app.js` | Layar UI-01 sampai UI-12 |
| `design/prototype/src/prototype.css` | Gaya di atas token admin `apps/cms` |

Jalankan `bun run ssk:prototype`, lalu `bun run ssk:prototype:check`. Pemeriksaan kedua memerlukan peramban; setel `CHROME_PATH` bila Playwright tidak memilikinya.

Ini bukan kode produk. Kode produk tidak boleh mengimpornya.
