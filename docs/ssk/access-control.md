# Kendali akses

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 6: lapisan penegakan izin slice S1.`

Matriks izin per peran ada di [katalog akses](katalog/akses.md), dihasilkan dari `spec/access.yaml`. Izin yang tidak tercantum berarti ditolak.

## 1. Empat pertanyaan, empat lapisan

```mermaid
flowchart TD
    A[Permintaan] --> B{1 Punya izin?<br/>RBAC}
    B -->|tidak| X[403]
    B -->|ya| C{2 Dalam cakupan?<br/>unit, langkah, milik}
    C -->|tidak| Y[404]
    C -->|ya| D{3 Boleh untuk catatan ini?<br/>pemisahan tugas, status}
    D -->|tidak| Z[403 atau 409 dengan alasan]
    D -->|ya| E[4 Database<br/>RLS, trigger, batasan]
```

Diagram menunjukkan bahwa setiap permintaan harus lolos izin, cakupan, dan aturan catatan sebelum database memeriksanya sekali lagi.

Layar hanya mencerminkan jawaban lapisan ini. Menyembunyikan tombol bukan pengamanan.

## 2. Peran dan jabatan dibedakan

- **Peran** memberi akses ke layar dan operasi. Peran `pejabat` membuka antrean.
- **Jabatan** memberi wewenang memutuskan. Sumbernya register pejabat dengan tanggal berlaku.

Seseorang dengan peran `pejabat` tetapi tanpa jabatan yang berlaku melihat antrean kosong dan tidak dapat memutuskan apa pun.

## 3. Pemisahan tugas

SOD-01 sampai SOD-07 ada di katalog. SOD-01 sampai SOD-04 ditegakkan trigger database karena pelanggarannya menyangkut uang dan keabsahan surat. Sisanya ditegakkan batasan `CHECK` antara penyusun dan penerbit.

Bila tidak ada pejabat yang memenuhi syarat, pengajuan ditolak dengan `NO_ELIGIBLE_APPROVER` dan menyebut langkahnya. Admin lalu menetapkan Plh. Sistem tidak pernah melewati langkah karena kekurangan orang.

## 4. Verifikasi ulang

Menetapkan atau mengakhiri pejabat, menerbitkan alur, menerbitkan templat, dan mencabut dokumen meminta kata sandi atau kode autentikator sekali lagi. Menyetujui ST tidak, karena dilakukan puluhan kali sehari; penggantinya MFA saat masuk untuk peran `pejabat` (OD-11).

## 5. Auditor

Auditor membaca semua unit tanpa hak tulis. Penetapannya wajib bertanggal akhir, dan setiap pembukaan dokumen serta biaya olehnya diaudit seperti pengguna lain.

## 6. Pengelola teknis

Administrator platform mengelola tenant dan akun. Peran itu tidak mendapat izin `ssk.*`, sehingga tidak dapat membaca ST lewat aplikasi. Akses langsung ke database tetap mungkin bagi pengelola server; pengendaliannya prosedur, bukan kode.

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
