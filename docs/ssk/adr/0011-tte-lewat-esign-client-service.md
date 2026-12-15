# ADR-SSK-0011: TTE lewat Esign Client Service, dengan OTP

- Status: Diusulkan
- Tanggal: 2026-12-15

## Konteks

Jalur TTE memerlukan tanda tangan tersertifikasi. BSrE menyediakan layanan yang dipasang di server instansi dan dipanggil lewat REST.

## Pilihan

- **A. Esign Client Service, penanda tangan dikenali lewat e-mail, bukti kehendak OTP.**
- **B. Sama, dengan NIK dan passphrase** yang diketik di SSK.
- **C. Pejabat mengunduh, menandatangani di aplikasi BSrE, lalu mengunggah kembali.**

| Kriteria | A | B | C |
| --- | --- | --- | --- |
| Kelebihan dan kekurangan | Satu layar; bergantung e-mail | Tercepat; rahasia tetap melewati SSK | Tanpa integrasi; banyak langkah |
| Keamanan | Kode sekali pakai | Passphrase bocor berarti semua dokumen dapat dipalsukan | SSK tidak melihat rahasia apa pun |
| Performa | Menunggu e-mail | Beberapa detik | Menit |
| Kemudahan perawatan | Satu adaptor | Satu adaptor | Hanya verifikasi |
| Skalabilitas | OTP dapat untuk beberapa berkas | Setara | Buruk untuk banyak berkas |
| Aksesibilitas | Isian kode biasa | Isian kata sandi biasa | Bergantung aplikasi lain |
| Dampak SEO | Tidak relevan | Tidak relevan | Tidak relevan |
| Implikasi UI/UX | Berpindah ke e-mail sekali | Tanpa berpindah | Berpindah aplikasi dua kali |
| Kompatibilitas | API versi 2 | API versi 1 dan 2 | Semua versi |
| Kompleksitas operasional | Butuh layanan terpasang | Sama | Rendah |
| Jangka panjang | Dapat diganti penyedia lain di belakang port | Sama | Tidak berkembang |

## Keputusan

Pilihan A, dengan B sebagai kemungkinan bila e-mail dinas tidak andal (OD-19). Pilihan C menjadi cadangan selama layanan belum terpasang.

## Akibat

- NIK tidak dikumpulkan SSK.
- Rute tanda tangan dikecualikan dari pencatatan isi permintaan, dan pengecualian itu diuji.
- SSK bergantung pada layanan milik Diskominfo. Bila mati, operator mengalihkan ke kertas (REQ-059).
