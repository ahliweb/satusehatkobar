# ADR-SSK-0013: PDF dibuat tanpa peramban di server

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

ADR-SSK-0005 mencetak dari HTML dan sengaja tidak membuat PDF di server. TTE memerlukan berkas PDF yang sudah jadi sebelum ditandatangani, dan isinya harus sama dengan yang dilihat pejabat.

## Pilihan

- **A. Pustaka PDF** yang menyusun halaman dari cuplikan, dijalankan pekerja terjadwal.
- **B. Peramban tanpa layar** yang mencetak HTML.
- **C. Operator mencetak ke PDF** dari peramban lalu mengunggahnya.

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Ringan; tata letak ditulis dua kali | Satu tata letak; runtime berat | Tanpa kode; mudah salah berkas |
| Keamanan | Permukaan kecil | Peramban di server produksi | Isi dapat berbeda dari cuplikan |
| Performa | Milidetik | Ratusan megabita memori | Bergantung orang |
| Kemudahan perawatan | Uji banding dengan HTML | Pembaruan peramban | Tidak ada |
| Skalabilitas | Baik | Perlu antrean | Buruk |
| Aksesibilitas | Tag PDF harus disusun sendiri | Tag sebagian otomatis | Bergantung peramban |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Pejabat melihat PDF aslinya | Sama | Langkah tambahan |
| Kompatibilitas | Huruf Arial atau padanannya harus disertakan | Sama | Berbeda antar komputer |
| Kompleksitas operasional | Rendah | Tinggi | Rendah |
| Jangka panjang | Deterministik, mudah diaudit | Berubah setiap versi peramban | Tidak layak |

## Keputusan

Pilihan A, hanya untuk jalur TTE. Pustakanya dipilih pada issue E2/04 dengan syarat: lisensi cocok dengan MIT, dapat menanam huruf, dan keluarannya sama untuk masukan yang sama. ADR-SSK-0005 tetap berlaku untuk jalur kertas.

## Akibat

Dua tata letak harus dijaga sama. Uji membandingkan teks PDF dengan teks halaman cetak untuk cuplikan yang sama.
