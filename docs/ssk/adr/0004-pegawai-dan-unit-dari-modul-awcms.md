# ADR-SSK-0004: Pegawai dan unit dari modul AWCMS

- Status: Diusulkan
- Tanggal: 2026-12-15

## Keputusan

- Orang dan hubungan kerjanya dibaca dari `hr_workforce` dan `profile_identity`. SSK tidak menyimpan daftar pegawai sendiri.
- Unit memakai `awcms_offices`. Tabel `awcms_ssk_units` menambah tingkat organisasi dan kode surat, karena jenis kantor bawaan tidak mengenal dinas atau puskesmas.
- Pangkat dan jabatan disimpan bertanggal di `awcms_ssk_staff_positions`.
- Pejabat penyetuju disimpan terpisah di register pejabat.

## Alasan

Salinan daftar pegawai akan menyimpang dari sumbernya pada mutasi pertama. Memisahkan jabatan dari peran menjawab Plt dan Plh tanpa mengubah hak akun.

## Akibat

- Modul `hr_workforce` harus aktif di tenant.
- NIP yang tercetak hanya sebaik data kepegawaiannya.
- Integrasi SIMPEG kelak cukup mengisi `hr_workforce`.
