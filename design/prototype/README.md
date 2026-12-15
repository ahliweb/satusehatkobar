# Prototipe Satu Sehat Kobar

Buka `index.html` di peramban. Tidak perlu jaringan atau server. Semua nama, nomor, dan angka adalah contoh, dan perubahan hilang saat halaman dimuat ulang.

- **Lihat sebagai** mengganti peran dalam empat kelompok: dinas, puskesmas, UPTD lain, dan mitra wilayah dari pusat sampai RT.
- **Keadaan** menampilkan daftar saat memuat atau gagal.
- **Ulangi dari awal** mengembalikan data contoh sebelum peserta berikutnya.

Setiap lembaga contoh memakai satu jalur naskah: kertas, TTE lewat SSK, atau SRIKANDI. Tanda tangan elektronik dan SRIKANDI adalah simulasi; tidak ada layanan yang dihubungi. Kode OTP simulasi tampil di layar.

Tugas untuk peserta ada di [rencana uji usabilitas](../../docs/ssk/ux.md).

## Bahan yang siap dibagikan

| Berkas | Isi |
| --- | --- |
| [`samples/duty-and-travel-letters.pdf`](samples/duty-and-travel-letters.pdf) | Contoh cetak: ST kertas, ST elektronik, SPD halaman depan dan belakang |
| [`screens/`](screens) | Gambar layar, terang dan gelap, desktop dan ponsel (awalan `m-`) |

Keduanya dibuat dari prototipe dengan `bun run ssk:prototype:export`. Jalankan lagi setiap kali prototipe berubah. Jangan menyunting hasilnya. Perintah ini memerlukan peramban dan `pdfunite` (paket `poppler-utils`).

## Mengubah prototipe

| Berkas | Isi |
| --- | --- |
| `design/prototype/src/rules.js` | Aturan bisnis menurut [algoritma.md](../../docs/ssk/algoritma.md) |
| `design/prototype/src/data.js` | Data contoh |
| `design/prototype/src/app.js` | Layar UI-01 sampai UI-19 |
| `design/prototype/src/prototype.css` | Gaya di atas token admin `apps/cms` |

Jalankan `bun run ssk:prototype`, lalu `bun run ssk:prototype:check`. Pemeriksaan kedua memerlukan peramban; setel `CHROME_PATH` bila Playwright tidak memilikinya.

Ini bukan kode produk. Kode produk tidak boleh mengimpornya.
