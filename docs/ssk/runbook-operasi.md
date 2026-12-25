# Runbook operasi SSK

## Metadata

- Version: `v0.1.21`
- Last updated: `2026-12-25`
- Changeset: `Bagian 4: tidak ada migrasi selama ekspor keluar berjalan; bagian 9: ekspor keluar ikut diukur sebelum memori jobs-dedicated dibatasi (REQ-036, #314). Sebelumnya: Bagian 15: menghentikan ekspor dan folder yang tertinggal (REQ-036, #312). Sebelumnya: Bagian 3: cara membaca security:readiness sesudah templat v0.24.0. Sebelumnya: Bagian 12: akun yang tidak tercatat bekerja di unit yang aktif (REQ-001, REQ-006, #296). Sebelumnya: Bagian 6 dan 12: agenda unit yang dipimpin, bagi pegawai yang pindah dan bagi Plt atau Plh yang tidak melihatnya (OD-31, #292). Sebelumnya: Bagian 8: kode alasan berkas yang ditolak dan yang dibaca operator surat; bagian 8 dan 10: berkas surat yang dicabut tidak ditunggu (REQ-027, #290). Sebelumnya: Bagian 3: rilis yang membawa migrasi 9034 (REQ-027, #288). Sebelumnya: Bagian 4: latihan naik versi ke v0.3.0 pada basis data sementara. Sebelumnya: Bagian 2, 3, dan 16: logo kop surat ada di kode, diunggah sebelum surat pertama terbit (OD-30, #251). Sebelumnya: Bagian 1, 2, dan 3: daftar sumber dana dan kode rekening ada di kode, diisi sebelum ST berbiaya pertama (OD-05, #260). Sebelumnya: Bagian 3: cara membaca security:readiness. Bagian 5: admin untuk setiap lembaga. Bagian 4: latihan naik versi ke v0.2.0 pada basis data sementara. Bagian 1: awalan nomor darurat dan jadwal tinjauan register pejabat (OD-29) masuk tabel keputusan yang ditunggu. Sebelumnya: Bagian 5, 6, dan 12: tanggal kepegawaian baru berlaku pada harinya, dan memutus akses pegawai yang pindah atau berhenti butuh langkah sendiri (#254). Sebelumnya: Bagian 2 dan 3: admin lembaga mencatat pangkat, jabatan, dan tingkat biaya pegawai sebelum surat pertama (REQ-078, #249). Sebelumnya: Bagian 2, 3, dan 16: menerbitkan alur dan templat sebelum dipakai, templat lama sesudah rilis susunan Lampiran I, dan larangan mundur setelah ada surat berformat itu (#250). Sebelumnya: Bagian 1, 2, 3, 12, dan 17: kewajiban faktor kedua bagi pejabat dan admin lembaga ditegakkan kode (OD-11, REQ-077). Sebelumnya: Bagian 1 dan 17: batas umur tanda tangan pemindai 7 hari (OD-26); yang belum tinggal pemasangan dan jadwalnya. Sebelumnya: Bagian 1, 2, 7, 12, dan 17: keputusan OD-03, OD-05, dan OD-11 yang belum dilaksanakan kode, dan syarat MFA di server. Sebelumnya: Bagian 8: pindaian di bucket privat atau direktori, dan arti penyimpanan yang tidak dapat dipakai pemindai (ADR-SSK-0015). Sebelumnya: Bagian 8: arti kode alasan berkas yang ditahan pemindai clamd (ADR-SSK-0008). Sebelumnya: Ekspor keluar: peran basis data sendiri, biaya dan NIP lengkap ikut, OD-27 bukan lagi keputusan terbuka (ADR-SSK-0016). Sebelumnya: Kode konflik role_is_system: bootstrap menolak peran sistem dengan kode ssk_admin_lembaga (perbaikan CI S1/26).`

Dokumen ini untuk **operator server** dan **pemilik**. Ia merangkum apa yang dikerjakan, dalam urutan apa, dan apa yang harus diperiksa, dengan rujukan ke [penerapan.md](penerapan.md) untuk perintah rinci. Ia tidak menggantikan [proses-dan-sop.md](proses-dan-sop.md) (langkah pengguna) dan tidak memutuskan apa pun yang menjadi hak pemilik.

## 0. Aturan sebelum memakai dokumen ini

- **Pelaku.** Setiap langkah bertanda salah satu: **operator** (menjalankan perintah di server) atau **pemilik** (memutuskan, membuat atau memutar rahasia, membuat dan mengunggah cadangan luar-host, memilih saluran peringatan). Kode di repositori ini tidak menyentuh server mana pun; semua yang tertulis di sini belum dijalankan terhadap produksi.
- **Server bersama.** Setiap perintah compose memakai `-p <nama-project>`. Jangan memakai `--remove-orphans`, `down -v` di produksi, atau menyentuh wadah, jaringan, dan volume stack lain ([penerapan.md](penerapan.md), "Aturan server bersama").
- **Rahasia** tidak pernah dicetak, disalin ke obrolan atau isu, atau di-commit. Nilai dibaca dari berkas berizin 600 dan diberikan ke perintah lewat nama variabel, bukan di argumen.
- **Data.** Staging berisi data sintetis saja ("Pegawai Contoh 01", nomor berawalan `99`, nomor dokumen berawalan `CONTOH/`). Data pasien tidak pernah masuk SSK. Berkas rencana bootstrap (bagian 5) berisi nama kantor yang sebenarnya dan tidak pernah masuk repositori.
- **Nilai yang belum diputuskan** ditulis `(ditetapkan pemilik; belum ditetapkan)`. Jangan mengisinya sendiri dari kebiasaan.

## 1. Keputusan yang masih terbuka dan akibatnya pada operasi

| Butir                                              | Keadaan                                | Akibat bagi operator                                                                                                                                                                                                                      |
| -------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wilayah, enkripsi, masa simpan, dan cadangan bucket pindaian (OD-25) | (ditetapkan pemilik; belum ditetapkan) | Bucketnya belum dibuat dan belum dibuktikan (penerapan.md bagian 12). Tanpa penyimpanan, unggah dan unduh pindaian menjawab `503 STORAGE_UNAVAILABLE`. Isinya wajib ikut cadangan (bagian 6 dan 7) |
| Umur terbesar tanda tangan pemindai (OD-26) | 7 hari (diputuskan 22 Desember 2026); **`clamd` belum dipasang** | Langkah pemasangannya di bagian 8. Unggahan yang lolos pemeriksaan struktur **ditahan** (`pending`) dan tidak dapat diunduh; peringatan `scan_pending` menyala 15 menit setelah setiap unggahan (bagian 10) |
| OD-03: pola nomor resmi | (ditetapkan pemilik; belum ditetapkan) | Nomor yang diterbitkan berawalan `CONTOH/` dan **bukan nomor resmi**. Belum ada layar untuk menetapkan pola resmi. Kode klasifikasi jalur kertas sudah ditetapkan, 094 (22 Desember 2026), tetapi belum dipakai di pola mana pun |
| Faktor kedua bagi pejabat dan admin lembaga (OD-11) | Diputuskan 17 Desember 2026; ditegakkan kode sejak REQ-077, **belum pernah dijalankan di server** | Pejabat atau admin lembaga tanpa faktor kedua dapat masuk, tetapi antrean persetujuan, keputusan, dan pengaturan lembaga dijawab `403 MFA_ENROLMENT_REQUIRED`. Minta mereka mendaftarkan autentikator sebelum versi ini dirilis (bagian 2 langkah 8 dan bagian 3) |
| Daftar pilihan sumber dana dan kode rekening (OD-05) | Diputuskan 15 dan 23 Desember 2026: satu daftar bersama, diisi admin lembaga dinas; ada di kode, **belum dipasang di server** (#260) | Daftarnya kosong sesudah pemasangan. Selama belum ada sumber dana yang aktif, biaya ST tidak dapat disimpan. Isinya diminta dari bagian keuangan dinas (bagian 2 langkah 11) |
| Saluran dan penerima peringatan                    | (ditetapkan pemilik; belum ditetapkan) | Peringatan hanya berupa baris log dan kode keluar sampai pemilik memilih saluran (bagian 10)                                                                                                                                              |
| Batas memori kontainer selain `clamav` (4 GiB)     | (ditetapkan pemilik; belum ditetapkan) | Satu kontainer dapat menghabiskan server bersama (bagian 9)                                                                                                                                                                               |
| Awalan nomor darurat dan pemegang bukunya          | (ditetapkan pemilik; belum ditetapkan) | Bila aplikasi lama tidak dapat dipakai, surat manual belum punya nomor yang sah. Ditetapkan sebelum produksi dibuka (bagian 13)                                                                                                           |
| Jadwal tinjauan register pejabat (OD-29)           | (ditetapkan pemilik; belum ditetapkan) | Penetapan pejabat yang keliru hanya terlihat bila seseorang membaca register atau catatan auditnya (SOP-002)                                                                                                                              |
| Jam cadangan                                       | Usulan: 18.00 UTC                      | Bawaan template (02.00 UTC) jatuh pada 09.00 WIB, jam kantor (bagian 7)                                                                                                                                                                   |

## 2. Urutan pertama kali, sebelum produksi dibuka

Produksi dibuka setelah slice S1 selesai, tetapi **hanya setelah** cadangan luar-host dibuat dan satu latihan pemulihan berhasil ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)). Urutan yang aman:

1. **Pemilik:** DNS dan sertifikat ([penerapan.md](penerapan.md) langkah 1), rahasia produksi yang berbeda dari staging (langkah 3).
2. **Operator:** direktori stack dan commit tertentu (langkah 2), build image (langkah 4).
3. **Operator:** `migrate` (bagian 4 di bawah), lalu menyalakan `postgres` dan `cms` (langkah 6) dengan nama host yang belum punya catatan DNS, dan tenant serta pemilik awal lewat `POST /api/v1/setup/initialize` dari dalam server (langkah 8). Endpoint itu terbuka sampai dipakai sekali.
4. **Operator:** bootstrap unit pertama dan admin lembaga pertama (bagian 5).
5. **Pemilik dan operator:** penyimpanan berkas dan variabelnya (bagian 8), jadwal cadangan pada jam usulan, cadangan luar-host pertama, dan latihan pemulihan yang berhasil (bagian 7).
6. **Operator dan pemilik:** peringatan (bagian 10) dan batas memori (bagian 9).
7. **Operator:** ganti `SSK_HOST` ke alamat sebenarnya dan nyalakan ulang `cms`; periksa kesehatan (langkah 7 dan 11).
8. **Pemilik dan operator:** MFA wajib bagi pejabat dan admin lembaga (OD-11). Syaratnya dua variabel MFA di [penerapan.md](penerapan.md) langkah 3. Minta admin lembaga pertama masuk dan mendaftarkan autentikator di layar akun (`/admin/account`) sebelum membuka untuk pengguna lain: tanpa faktor kedua ia tidak dapat mendaftarkan unit, menetapkan pejabat, atau menyusun dan menerbitkan alur dan templat (`403 MFA_ENROLMENT_REQUIRED`). Hal yang sama berlaku bagi setiap pejabat: tanpa faktor kedua ia tidak dapat membuka antrean persetujuan. `bun run security:readiness` menyebut berapa pemegang izin itu yang belum mendaftar, per tenant, sebagai peringatan.
9. **Dua admin lembaga:** alur persetujuan per jenjang dan templat ST serta SPD. Tanpa alur yang terbit ST tidak dapat diajukan, dan tanpa templat yang terbit surat tidak dapat diterbitkan. Versi diterbitkan admin selain penyusunnya, jadi satu admin saja tidak cukup. Di layar Templat naskah, tombol "Pakai susunan baku" mengisi templat kosong dengan susunan Lampiran I ([naskah-cetak.md](naskah-cetak.md) bagian 3).
10. **Admin lembaga:** pangkat, jabatan, dan tingkat biaya pegawai ([proses-dan-sop.md](proses-dan-sop.md) SOP-008). Dahulukan pejabat yang menandatangani surat dan pegawai yang akan berangkat. Tanpa isian itu surat tetap terbit, dengan titik-titik untuk pangkat dan tingkat biaya.
11. **Admin lembaga dinas:** daftar sumber dana dan kode rekening di layar Sumber dana dan rekening ([proses-dan-sop.md](proses-dan-sop.md) SOP-009), dengan isi dari bagian keuangan dinas. Kerjakan sebelum ST berbiaya pertama: tanpa sumber dana yang aktif, langkah biaya tidak dapat disimpan. Admin puskesmas dan UPTD hanya membaca daftar ini.
12. **Admin lembaga:** logo kop surat di layar Unit dan pejabat ([proses-dan-sop.md](proses-dan-sop.md) SOP-010). Admin lembaga dinas mengunggah logo daerah, admin puskesmas atau UPTD logo lembaganya sendiri, dari berkas resmi yang disediakan dinas. Kerjakan sebelum surat pertama terbit: surat yang terbit tanpa logo tetap tanpa logo.

## 3. Rilis biasa

- **Operator.** Ikuti [penerapan.md](penerapan.md) langkah 2, 4, 5, 6, dan 7: tarik commit yang ditetapkan, bangun image, jalankan `migrate`, nyalakan ulang `cms`, periksa kesehatan.
- **Urutan platform:** cadangkan, migrasi dengan peran pemilik, ganti `cms` dan `jobs` ke versi yang sama, periksa kesehatan, catat ([system-design.md](system-design.md) bagian 10). Cadangan segar dan lolos sebelum migrasi adalah syarat, bukan saran.
- **Sebelum rilis yang membawa kewajiban faktor kedua (REQ-077):** minta setiap pejabat dan admin lembaga mendaftarkan autentikator di `/admin/account`, dan pastikan dua variabel MFA terisi ([penerapan.md](penerapan.md) langkah 3). Sesudah rilis itu, akun kedua peran yang belum mendaftar dijawab `403 MFA_ENROLMENT_REQUIRED` pada antrean persetujuan, keputusan, dan pengaturan lembaga sampai ia mendaftar; pekerjaannya sebagai pegawai tidak terganggu.
- **Sesudah rilis yang membawa susunan Lampiran I (migrasi 9028):** admin lembaga menyusun versi baru templat ST dan SPD dengan "Pakai susunan baku", dan admin lain menerbitkannya. Sampai itu terjadi, templat yang sudah terbit tetap memakai daftar bloknya, jadi suratnya belum memuat Dasar, Kepada, Untuk, dan sepuluh baris SPD. Bloknya sendiri langsung mencetak bentuk yang baru: judul di atas kotak paraf, titik-titik untuk pangkat penanda tangan yang belum tercatat, tempat dan tanggal pada SPD, serta bagian I sampai VIII di halaman belakangnya. ST yang diajukan sebelum rilis dan terbit sesudahnya mencetak titik-titik untuk akun, dan nama unit pegawai sebagai instansinya; operator melengkapinya dengan tangan.
- **Sesudah rilis yang membawa isian jabatan (migrasi 9029):** admin lembaga mencatat pangkat, jabatan, dan tingkat biaya pegawainya di layar Unit dan pejabat; saringan "Belum diisi" menunjukkan sisanya. Pangkat dan tingkat biaya pelaksana disalin saat ST diajukan, jadi ST yang diajukan sebelum isiannya ada tetap mencetak titik-titik. Pangkat penanda tangan dibaca saat surat terbit. Migrasinya tidak menulis baris apa pun. Baris yang pernah dimasukkan pemilik basis data untuk unit yang bukan tempat pegawai itu bekerja sekarang berhenti tercetak.
- **Sesudah rilis yang membawa daftar sumber dana (migrasi 9031 dan 9032):** tiga langkah, berurutan.
  1. Jalankan ulang rencana bootstrap yang sama (bagian 5), supaya peran admin lembaga menerima `ssk.budget_codes.read` dan `ssk.budget_codes.manage`.
  2. Admin tenant menambahkan `ssk.budget_codes.read` ke peran `ssk_pegawai`, `ssk_pejabat`, `ssk_keuangan`, dan `ssk_auditor` (bagian 6). Tanpa izin itu langkah biaya mengatakan izinnya belum diberikan, dan baris biaya tidak dapat ditambah.
  3. Admin lembaga dinas mengisi daftarnya (bagian 2 langkah 11).

  Nyalakan ulang `cms` segera sesudah `migrate`: di antara keduanya aplikasi lama masih mengirim kode bebas, dan basis data menolak menyimpannya. Migrasinya tidak menulis satu butir pun dan tidak mengubah baris biaya yang sudah tersimpan. Draf lama yang kodenya tidak ada di daftar ditandai di langkah biaya dan harus dipilih ulang sebelum diajukan. ST yang sudah diajukan dan surat yang sudah terbit tidak berubah.
- **Sesudah rilis yang membawa logo kop (migrasi 9033):** admin lembaga mengunggah logonya (bagian 2 langkah 12). Tidak ada izin baru, jadi bootstrap tidak perlu diulang. Migrasinya tidak menulis satu baris pun, dan surat yang sudah terbit tidak berubah: cetakan ulangnya tetap tanpa logo.
- **Rilis yang membawa status Ditandatangani pada ST (migrasi 9034):** tidak ada langkah tambahan. Migrasinya mengubah satu kali ST yang pindaiannya sudah lolos sebelum rilis ini. Ganti `jobs` bersama `cms`: sesudah migrasi, pekerjaan pemindaian versi lama berhenti dengan galat (`[ORDER_NOT_SIGNED]`) pada pindaian ST yang lolos. Berkasnya tetap `pending`, dan berkas lain yang menunggu di belakangnya juga tidak diperiksa. Semuanya diperiksa lagi begitu `jobs` yang baru berjalan.
- **Sesudah rilis** yang menambah izin SSK (rilis slice berikutnya): jalankan ulang rencana bootstrap yang sama (bagian 5); izin baru diberikan pada peran admin lembaga dan tidak ada yang lain berubah. Untuk peran lain lihat bagian 6.
- **Cek:** `cms` berstatus `healthy`, `GET /api/v1/health` menjawab 200, `ops/synthetic-check.sh` tidak melaporkan `databaseReachable: false`, dan `bun run ssk:metrics:check` berakhir `success` di staging.
- **`bun run security:readiness` belum dapat dipakai sebagai tanda lolos.** Perintah platform itu mencetak `GO-LIVE DIBLOKIR` dan keluar dengan kode 1 juga pada penerapan yang benar. Baca barisnya satu per satu:
  - **Selalu gagal:** "No hardcoded secret" dan ".env not tracked by git". Keduanya memanggil `git`, yang tidak ada di image. Dari checkout, yang pertama menandai nama variabel seperti `secretary` dan `passwordReset`, bukan rahasia, dan yang kedua lolos.
  - **Harus diselesaikan sebelum rilis:** setiap kegagalan kritis lain. Diukur 24 Desember 2026 dari checkout, pada basis data baru dengan peran aplikasi dan konfigurasi produksi lengkap: tidak ada kegagalan kritis lain. Modul `commerce` bawaan template tidak lagi menyebabkannya sejak v0.24.0.

## 4. Migrasi

- Migrasi hanya maju. Berkas yang sudah diterapkan tidak boleh diubah isinya (checksum menolaknya); kesalahan diperbaiki dengan migrasi baru. Migrasi SSK bernomor 9000 sampai 9999 dan hanya menambah.
- **Operator:** `docker compose -p "$P" $F --profile migrate run --rm migrate` ([penerapan.md](penerapan.md) langkah 5). `migrate` memakai DSN pemilik dari `SETUP_DATABASE_URL`. Jangan menjalankannya selama ekspor keluar berjalan (bagian 15): ekspor memegang tabel yang sudah dibacanya, dan migrasi yang mengubah tabel itu gagal sesudah menunggu 5 detik.
- **Bila gagal:** baca `docker compose -p "$P" $F logs --no-color --tail 50 migrate`, jangan menjalankannya berulang-ulang, dan jangan menyunting basis data dengan tangan. Bila sebagian migrasi sudah berlaku, berhenti dan **pemilik memutuskan**: pulihkan dari cadangan sebelum migrasi (bagian 11) atau perbaiki maju dengan migrasi baru.
- **Cek:** `migrate` keluar dengan status 0 dan lognya tanpa galat.
- **Pernah dicoba di basis data sementara, belum di server (23 Desember 2026).** Skema dan tenantnya dibuat dengan commit yang terpasang di staging sejak 17 Desember 2026, lalu dimigrasikan ke migrasi rilis v0.3.0: ke-34 migrasi SSK berlaku dalam sekitar satu detik, dan `migrate` kedua tidak mengubah apa pun. Tabel daftar sumber dana dan kode rekening serta tabel logo kop ada, kosong, dan dijaga RLS. Sesudah itu peran `owner` belum memegang satu pun izin `ssk.*` sampai backfill di bagian 6 dijalankan (31 izin). Bootstrap bagian 5 lalu membuat unit pertama dan peran admin lembaga (15 izin), dan mengulanginya melaporkan `unchanged`. Yang tidak dicoba: data staging yang sebenarnya, dan menjalankan image lama di atas skema baru.

## 5. Bootstrap unit pertama dan admin lembaga pertama

**Mengapa perlu.** Tidak ada peran yang memegang cakupan "semua" untuk `ssk.units.manage` ([access-control.md](access-control.md)), jadi dinas, UPTD, dan puskesmas pertama tidak dapat dibuat lewat layar atau API. Perintah `bun run ssk:bootstrap` membuatnya sekali per tenant. Sesudah itu admin lembaga membuat unit di bawahnya lewat layar biasa.

**Sifatnya:**

- **Idempoten.** Menjalankan rencana yang sama lagi tidak mengubah apa pun dan melaporkan `unchanged`.
- **Semua atau tidak sama sekali.** Satu transaksi. Satu konflik (kode surat sudah dipakai unit lain, kantor sudah ada di bawah induk lain, kantor sudah punya unit dengan jenis lain) menolak seluruh rencana dan tidak menulis apa pun. Tidak ada yang ditimpa atau dipindahkan.
- **Latihan kering bawaan.** Tanpa `--apply`, pernyataan yang sama dijalankan lalu dibatalkan, sehingga laporannya sama dengan yang akan terjadi.
- **Gagal tertutup pada sambungan salah.** Ia menolak berjalan sebagai peran aplikasi atau peran pekerja (kode keluar 78); ia butuh sambungan pemilik yang mengabaikan keamanan tingkat baris (superuser atau `BYPASSRLS`).
- **Dicatat.** Setiap `--apply` yang berhasil menulis satu baris audit `ssk.bootstrap.applied`, dan yang ditolak menulis `ssk.bootstrap.refused`, hanya berisi kode dan hitungan (bukan nama kantor, kode surat, atau ID). Kantor, peran, izin peran, dan penugasan peran ditulis lewat penulis milik modul `tenant_admin` dan `identity_access`, sehingga ikut meninggalkan baris audit dan peristiwa penugasan platform dengan `recordedBy` sebagai pelakunya (baris platform itu menyebut kode kantor dan kode peran; itu catatan platform, bukan audit SSK).
- **Tidak membuat orang.** Pengguna dan penempatannya di sebuah unit (data kepegawaian) dibuat lewat layar platform dan SDM. Bootstrap hanya memberi pengguna yang sudah ada peran `ssk_admin_lembaga` dan izin yang diberikan spesifikasi kepada peran itu, tidak lebih.

**Langkah (operator).**

1. **Siapkan rencana** sebagai berkas di server, berizin 600, di luar repositori. Satu objek JSON; bentuknya (contoh sintetis; kantor nyata hanya ada di berkas operator):

```json
{
  "tenantCode": "kode-tenant",
  "recordedBy": "<id pengguna tenant yang tercatat sebagai pembuat>",
  "units": [
    {
      "key": "dinas",
      "kind": "dinas",
      "officeCode": "DINAS-CONTOH",
      "name": "Dinas Contoh",
      "letterCode": "DNS-CTH",
      "parent": null
    },
    {
      "key": "uptd1",
      "kind": "laboratorium_kesehatan",
      "officeCode": "UPTD-CONTOH-01",
      "name": "UPTD Contoh Satu",
      "letterCode": "UPTD-CTH-01",
      "parent": "dinas"
    },
    {
      "key": "pkm1",
      "kind": "puskesmas",
      "officeCode": "PKM-CONTOH-01",
      "name": "Puskesmas Contoh Satu",
      "letterCode": "PKM-CTH-01",
      "parent": "dinas"
    }
  ],
  "institutionAdmin": { "tenantUserId": "<id pengguna tenant admin lembaga>" }
}
```

`kind` dan induknya mengikuti ALG-007 ([algoritma.md](algoritma.md)): dinas tanpa induk; puskesmas, rumah sakit, dan UPTD di bawah dinas; unit di dalam lembaga di bawah lembaganya. `letterCode` 2 sampai 20 karakter huruf kapital, angka, atau `-`. `institutionAdmin` boleh dihilangkan. `recordedBy` dan `tenantUserId` adalah pengguna tenant yang **sudah ada** (misalnya pemilik awal dari langkah setup); tidak ada nama orang di berkas.

2. **Latihan kering**, dengan DSN akun pemilik basis data (superuser) dalam variabel `DATABASE_URL` yang dibaca dari berkas berizin 600. Bila `SETUP_DATABASE_URL` menunjuk peran `awcms_setup`, perintah menolak (kode 78); pakai DSN akun `POSTGRES_USER`:

```bash
export DATABASE_URL="$(cat .secrets/owner-dsn)"    # berkas 600, tidak dicetak
docker compose -p "$P" $F --profile migrate run --rm -T -e DATABASE_URL migrate \
  bun scripts/ssk-bootstrap.ts --plan=- < /jalur/rencana.json
```

`-T` dan `<` diperlukan agar rencana terbaca dari stdin; `-e DATABASE_URL` meneruskan nilai lewat nama. Hasil yang benar: `DRY-RUN: no conflict; nothing was written` dan satu baris per unit (`create`, `attach`, atau `unchanged`).

3. **Terapkan** dengan perintah yang sama ditambah `--apply`. Hasil: `APPLY: <n> row(s) written`. Kode keluar 0 selesai; 1 ditolak karena konflik (tidak ada yang ditulis; kodenya tercetak: `office_parent_mismatch`, `unit_differs`, `letter_code_taken`, `recorded_by_not_found`, `admin_user_not_found`, `permission_missing`, `role_is_system`); 64 rencana tidak lolos pemeriksaan bentuk (setiap masalah dicetak tanpa nilainya); 78 sambungan salah atau tenant tidak ada atau tidak aktif.
4. **Ulangi untuk memeriksa idempoten:** semua baris `unchanged`, `0 row(s) written`.
5. **Tempatkan admin lembaga di unitnya** lewat layar SDM, dengan masa kerja di kantor dinas yang sudah mulai. Bila belum, bootstrap mencetak peringatan: peran itu belum menjangkau apa pun karena cakupan "lembaga" dibaca dari unit tempat pengguna bekerja.
6. **Cek di layar:** admin lembaga masuk (MFA aktif), membuka daftar unit, melihat unit yang dibuat, dan dapat membuat satu unit anak (misalnya bidang) di bawah dinas.
7. **Beri setiap lembaga lain adminnya sendiri.** Puskesmas, rumah sakit, instalasi farmasi, dan laboratorium adalah lembaga tersendiri. Admin dinas dapat membuatnya di layar, tetapi sesudah itu tidak melihatnya maupun unit di bawahnya. Tempatkan seorang pegawai di lembaga itu lewat layar SDM, lalu beri ia peran `ssk_admin_lembaga` lewat layar peran. Ia yang mengisi unit, pejabat, dan jabatan pegawai di lembaganya.

- **Mundur:** tidak ada perintah pembatal; data yang salah diperbaiki lewat layar unit (nama, kode surat, status) karena kantor dan unit yang dibuat bootstrap adalah data biasa. Rencana yang konflik tidak menulis apa pun.
- **`role_is_system`:** sudah ada peran sistem dengan kode `ssk_admin_lembaga`. Bootstrap tidak pernah memberi peran sistem (seperti `owner`, yang memegang seluruh katalog izin) dan menolak seluruh rencana. Periksa peran itu di layar peran; jangan mengubah tanda sistemnya dengan tangan.
- **`permission_missing`:** katalog izin di basis data belum memuat izin SSK; `migrate` belum dijalankan pada rilis ini.

## 6. Izin dan peran

- **Peran produk** adalah peran tenant dengan `role_code` `ssk_<id peran>` ([access-control.md](access-control.md)); izin platform dan cakupan SSK adalah dua lapis. Admin tenant membuat peran lain (misalnya `ssk_pegawai`, `ssk_pejabat`, `ssk_operator_surat`), memberinya izin yang dibutuhkan, dan menugaskannya lewat layar peran. Peran `ssk_admin_lembaga` dibuat dan diisi oleh bootstrap.
- **Backfill izin pemilik:** katalog izin global bertambah pada setiap rilis yang memuat migrasi izin, sedangkan peran `owner` tenant yang sudah ada tidak otomatis menerimanya. `bun run identity-access:permissions:backfill` (latihan kering bawaan; `--commit` untuk menulis; `--tenant <kode>` untuk satu tenant) melengkapi peran `owner` dengan izin yang lebih baru dari peran itu. Jalankan latihan kering lebih dulu dan baca daftarnya sebelum `--commit`: ia memperluas otorisasi. Ia tidak menyentuh peran `ssk_*`.
- **Peran `ssk_admin_lembaga`** dilengkapi dengan menjalankan ulang rencana bootstrap sesudah rilis (bagian 3).
- **Pegawai yang pindah atau berhenti:** tanggal di data kepegawaian hanya mengubah cakupan unit dan lembaganya, dan baru pada harinya, bukan saat dicatat. Untuk memutusnya hari ini, catat hari ini sebagai tanggal pindah atau berhentinya. ST dan agenda miliknya, agenda unit yang ia pimpin, langkah persetujuannya, dan bacaan auditor tetap terbuka sampai perannya atau akunnya dicabut dan jabatannya diakhiri di layar Unit dan pejabat.
- **Cek:** pengguna dengan peran yang benar melihat menu SSK; pengguna tanpa peran menerima `403 ACCESS_DENIED`.

## 7. Cadangan, latihan pemulihan, dan pemulihan

- **Cadangan harian dan salinan luar-host:** [penerapan.md](penerapan.md) langkah 9. Pembuatan dan pengunggahan cadangan luar-host adalah pekerjaan **pemilik**; operator menjalankan layanan `backup` dan `offsite-copy` dan memeriksa hasilnya.
- **Jam (usulan, menunggu keputusan pemilik):** cadangan 18.00 UTC (01.00 WIB), salinan luar-host 18.15 UTC, latihan pemulihan mingguan. Bawaan template, 02.00 UTC, jatuh pada 09.00 WIB. Jadwal pekerja tidak menetapkan zona waktu dan mengikuti zona server; tetapkan dan catat saat memasang. Contoh baris cron ada di penerapan.md langkah 9.
- **Isi penyimpanan pindaian harus ikut cadangan** bersama basis data, dalam jendela yang sama (bagian 8). Basis data tanpa berkasnya hanya menyisakan sidik jari.
- **Latihan pemulihan:** `docker compose -p "$P" $F --profile restore-drill run --rm restore-drill`. Ia memulihkan ke basis data sementara, memeriksa, lalu membuangnya; ia tidak dapat menyentuh basis data hidup. Berhasil bila keluar dengan status 0 dan menambah bukti di volume cadangan. **Produksi tidak dibuka sebelum satu latihan berhasil.** Latihan menguji basis data; ia tidak menguji pindaian, jadi periksa secara terpisah bahwa isi penyimpanan pada salinan cadangan dapat dibaca.
- **Kunci MFA tidak ada di cadangan basis data.** `AUTH_MFA_SECRET_ENCRYPTION_KEY` disimpan pemilik bersama rahasia lain ([penerapan.md](penerapan.md) langkah 3). Pemulihan ke server dengan kunci lain membuat kode autentikator setiap akun tidak dapat diperiksa.
- **Umur cadangan:** `ops/ssk-backup-age-check.sh` gagal bila cadangan berhasil terakhir lebih tua dari 26 jam (bagian 10).
- **Pemulihan sungguhan** (basis data rusak, migrasi gagal separuh, data terhapus): pekerjaan yang diputuskan **pemilik**, bukan otomatis. Prosedur ada di [deployment.md](../deployment.md): bagian "Restore drills default to isolated/disposable" untuk perintah pemulihan ke basis data yang ditentukan, dan paragraf "DB recovery when a rollback is not schema-compatible" untuk keputusan memulihkan atau memperbaiki maju. Urutannya: (1) hentikan `cms` dan jadwal pemindai agar tidak ada tulisan baru; (2) pulihkan **dulu ke basis data sementara** dan periksa; (3) pemilik memutuskan memulihkan ke basis data hidup; (4) pulihkan isi penyimpanan pindaian dari jendela cadangan yang sama; (5) nyalakan `cms` dan jadwal pemindai.
- **Sesudah pemulihan, periksa:** `bun run ssk:metrics:check` berakhir `success` (khususnya selisih buku nomor dan dokumen 0), tiga atau empat surat contoh dapat dibuka dan pindaiannya dapat diunduh.
- **Kehilangan data sejak cadangan terakhir** dilaporkan ke pemilik apa adanya (waktu cadangan terakhir dan perkiraan jumlah surat yang terbit sesudahnya, dari buku nomor surat yang masih tercetak atau tersalin). Nomor yang terbit sesudah cadangan dan hilang **tidak boleh dipakai ulang** untuk surat lain tanpa keputusan pemilik; lihat bagian 13.

## 8. Berkas pindaian dan pemindai

- **Penyimpanan (OD-25, ADR-SSK-0015):** di produksi satu bucket privat Cloudflare R2, dipasang lewat `ops/ssk/object-store.override.yaml`; di staging dan mesin lokal boleh satu direktori (`SSK_FILE_STORE_DIR`). **Bucketnya belum dibuat**; langkahnya di [penerapan.md](penerapan.md) bagian 12. Tanpa penyimpanan yang sah unggah dan unduh menjawab `503`, dan **tidak ada** yang disimpan di mana pun.
- **Layanan `jobs` dan `jobs-dedicated` membaca penyimpanan yang sama** untuk pemindaian dan ekspor (bagian 15), dengan pasangan kunci yang hanya dapat membaca.
- **Pemindai (OD-26, ADR-SSK-0008):** daemon ClamAV di server sendiri, layanan `clamav` dan pengunduh tanda tangannya `clamav-signatures` di `ops/ssk/clamav.override.yaml`. **Belum dipasang**; langkahnya di penerapan.md bagian 13. `bun run ssk:files:scan` menolak berkas yang gagal pemeriksaan struktur, menanyakan sisanya ke daemon, dan **menahan** (`pending`) setiap berkas yang tidak mendapat jawaban pasti. Berkas yang ditahan tidak dapat diunduh (`409 FILE_NOT_READY`). Itu keadaan aman, bukan galat.
- **Berkas yatim** (objek tanpa baris, karena proses mati di tengah unggahan): jangan menghapus sendiri. Cara menemukannya ada di penerapan.md bagian 12; hasilnya ditinjau bersama pemilik. Pembersih terjadwal belum ada.
- **Cek:** unggah satu PDF sintetis di staging dengan akun operator surat: `201`, `scanStatus: pending`, dan satu objek baru di penyimpanan.

**Kode alasan berkas yang ditahan.** Pekerjaan pemindaian mencetaknya di baris statusnya, misalnya `3 file(s) are held in quarantine without a verdict (scan_limit_exceeded: 3); scanner: clamd.`, dan mencatat `fileId` tiap berkas di lognya. Bila daemonnya mati, hanya berkas yang sedang diperiksa saat itu yang disebut.

| Kode | Arti | Tindakan |
| --- | --- | --- |
| `no_scanner_configured` | Pekerjaan berjalan tanpa alamat pemindai | Sertakan `ops/ssk/clamav.override.yaml` di perintah compose |
| `signature_age_limit_missing`, `scanner_port_invalid` | Variabel `SSK_CLAMD_*` kosong atau bukan angka yang sah | Perbaiki `.env` stack; `config:validate` menyebut variabelnya |
| `scanner_not_reachable` | Daemon mati, belum siap, atau tidak satu jaringan dengan `jobs` | `docker compose -p "$P" $F ps clamav` dan lognya; nyalakan lagi |
| `signatures_outdated` | Tanda tangan lebih tua dari batas pemilik | Baca log `clamav-signatures`: unduhannya gagal, atau versinya sudah diblokir (penerapan.md bagian 13) |
| `signatures_age_unknown` | Daemon tidak menyebut tanggal tanda tangannya, atau jam salah satu mesin keliru | Periksa jam server dan log `clamav` |
| `scanner_timeout`, `connection_lost` | Daemon tidak selesai menjawab atau memutus sambungan | Bila satu berkas: lihat baris `scan_limit_exceeded`. Bila semua: periksa memori dan log `clamav` |
| `scan_limit_exceeded`, `stream_limit_exceeded` | Isi berkas itu melampaui batas pemeriksaan daemon | Minta operator surat memindai ulang lembarnya (200 dpi, hitam putih) dan mengunggah penggantinya |
| `scanner_restarted` | Daemon mati saat memeriksa berkas itu dan hidup lagi | Bila berulang pada `fileId` yang sama, berkas itulah penyebabnya: minta penggantinya, dan laporkan versi ClamAV-nya |
| `object_missing` | Objek berkas itu tidak ada di penyimpanan yang dibaca `jobs` | Pastikan `jobs` dan `cms` memakai penyimpanan yang sama, lalu pulihkan objeknya dari cadangan dengan kunci yang sama. Tanpa cadangan: minta pindaian baru; berkas yang sama persis ditolak sebagai duplikat |
| `store_unavailable` | Penyimpanan tidak dapat dibaca | Baca log `SSK file store request failed`: `403` berarti kuncinya salah atau dicabut, `NoSuchBucket` berarti nama bucketnya salah. Pada direktori: periksa izin berkasnya. Setelah tiga berturut-turut jalan itu berhenti |
| `unknown_answer`, `scanner_error` | Jawaban yang tidak dikenal | Catat versinya dan laporkan; jangan menandai berkas dengan tangan |

Lima baris pertama menyangkut daemonnya, jadi jalan itu berhenti lebih awal; begitu pula `scanner_timeout` dan `connection_lost` bila daemonnya tidak menjawab lagi selama dua menit. Sisanya menyangkut satu berkas, dan berkas lain tetap diperiksa. **Jangan mengubah `scan_status` dengan tangan** dan jangan menaikkan batas di `ops/ssk/clamd.conf` untuk meloloskan satu berkas.

**Kode alasan berkas yang ditolak.** Penolakan tidak dapat ditarik kembali, dan berkas yang sama persis tidak dapat diunggah lagi pada surat itu. Layar suratnya menyebut alasannya dan apa yang perlu dilakukan operator surat, tanpa kodenya. Kodenya ada di log pekerjaan pemindaian (`SSK file rejected by the scan.`, dengan `fileId`) dan di kolom `scan_reason`. Bila yang ditolak adalah pindaian pengganti, pindaian yang lama tetap berlaku.

| Kode | Yang dibaca operator surat | Tindakan |
| --- | --- | --- |
| `encrypted` | PDF-nya terkunci | Tidak ada. Operator surat menyimpannya ulang tanpa kata sandi |
| `script`, `launch_action`, `embedded_file`, `rich_media`, `form_submission` | PDF-nya memuat skrip, formulir, atau lampiran | Tidak ada. Operator surat memindai suratnya langsung ke PDF |
| `type_not_pdf`, `type_empty`, `type_too_large` | Berkasnya rusak atau bukan PDF yang utuh | Tidak diharapkan: unggahannya sudah melewati pemeriksaan yang sama. Operator surat memindai ulang; bila berulang, laporkan |
| `fingerprint_mismatch` | Sama dengan baris di atasnya | Isi di penyimpanan berubah sesudah diunggah. Pindaian ulang tidak menyelesaikan penyebabnya: periksa penyimpanannya dan laporkan ke pemilik |
| Kode lain, misalnya `win_test_eicar_hdb_1` atau `infected` | Pemindai menemukan ancaman; berkasnya jangan dibuka, dan admin sistem diberi tahu | Kodenya nama tanda tangan ClamAV yang mengenalinya. Jangan membuka berkasnya. Laporkan `fileId` dan kodenya ke pemilik: perangkat asal berkas itu mungkin terinfeksi |

**Berkas surat yang dicabut.** Pemindai tidak memeriksanya lagi. Berkas yang masih menunggu tetap `pending` dan tidak dapat diunduh; layar, peringatan `scan_pending`, dan ekspor keluar tidak menunggunya.

**Berkas yang lama diperiksa.** Berkas yang melampaui batas waktu daemon memakai 45 detik pada setiap jalan, dan satu jalan paling lama 15 menit. Bila belasan berkas seperti itu menunggu, berkas yang lebih tua dari mereka tidak sempat ditanya. Minta penggantinya; berkas yang sudah digantikan tidak ditanya lagi.

## 9. Batas memori kontainer

- **Keadaan:** tidak ada batas memori pada layanan `postgres`, `cms`, dan `jobs` di `compose.production.yaml` maupun di `ops/ssk/traefik.override.yaml`. Hanya `clamav` yang dibatasi, 4 GiB (keputusan pemilik 2026-12-22, `ops/ssk/clamav.override.yaml`). Satu proses yang tumbuh dapat menghabiskan memori server bersama dan menjatuhkan stack lain.
- **Nilai batas** adalah `(ditetapkan pemilik; belum ditetapkan)`. Hasil uji beban lokal ([hasil-uji-beban.md](hasil-uji-beban.md)) diukur pada mesin lain dan **bukan** dasar kapasitas; jangan menyalin angkanya.
- **Langkah (operator, sebelum produksi):**
  1. Ukur pemakaian nyata staging pada jam sibuk: `docker stats --no-stream` untuk wadah stack itu, dan `free -h` di server. Catat puncaknya. Untuk `jobs-dedicated`, ukur saat ekspor keluar berjalan: proses yang kehabisan memori dimatikan tanpa sempat menghapus foldernya (bagian 15).
  2. Usulkan batas per layanan kepada pemilik dengan dasar ukuran itu dan sisakan ruang untuk stack lain.
  3. Setelah pemilik menetapkan, tambahkan batas di berkas override per lingkungan (bukan di `compose.production.yaml`), misalnya `mem_limit` per layanan, dan sesuaikan `tests/ssk-deploy-compose.test.mjs`, yang menjaga isi override.
  4. Terapkan dengan `docker compose -p "$P" $F up -d <layanan>` (perintah `restart` tidak menerapkan perubahan konfigurasi compose). Itu mengganti wadah: rencanakan henti singkat.
- **Cek:** `docker inspect` menunjukkan batas pada wadah yang baru (tanpa mencetak environment) dan `cms` kembali `healthy`.
- **Mundur:** kembalikan salinan override sebelumnya dan buat ulang wadahnya dengan `up -d`.

## 10. Tanggapan peringatan (S1/25)

Sumbernya `bun run ssk:metrics:check` (tiap 5 menit, sebagai `awcms_worker`): satu baris log `warning` per sinyal dengan `signal`, `value`, `limit`, `unit`; status `partial`, kode keluar 1. Angka saja, tanpa nama, NIP, atau ID pengguna. Pemasangan jadwal, pemeriksa host, dan **pemilihan saluran dan penerima oleh pemilik** ada di [penerapan.md](penerapan.md) bagian 15; sampai itu dikerjakan, peringatan hanya terbaca di log pekerjaan (`$AWCMS_JOB_LOG/ssk-metrics-check.log`) dan di kode keluar.

| Sinyal                | Batas                                                                            | Arti                                                       | Cek pertama                                                                                                                                                           | Tindakan                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `step_late`           | langkah `open` lebih lama dari batas tunggu alurnya (bawaan 2 hari kerja, OD-07) | Ada antrean persetujuan yang tidak dibuka                  | Beranda dan antrean persetujuan di layar (angka `lateOpenSteps` memberi jumlahnya, bukan siapa)                                                                       | Sampaikan ke unit yang bersangkutan; bila pejabat berhalangan, Plh ditetapkan admin dengan dasar tertulis (SOP-002). Bukan galat sistem |
| `scan_pending`        | berkas `pending` lebih dari 15 menit; berkas surat yang dicabut tidak dihitung   | Pemindai atau pekerja tidak berjalan                       | Selama `clamd` belum dipasang: **diharapkan** untuk setiap unggahan. Sesudahnya: jalankan `bun run ssk:files:scan` sekali dan cocokkan kode alasannya dengan tabel di bagian 8 | Pulihkan pemindai atau pekerjanya; berkas tetap ditahan dan tidak hilang                                                                |
| `outbox_old`          | pengiriman peristiwa domain `pending` lebih dari 10 menit                        | Pekerja peristiwa mati                                     | Log `domain-events-dispatch` dan apakah entri cron `domain-events:dispatch` berjalan                                                                                  | Pulihkan pekerja; pengiriman mengejar sendiri                                                                                           |
| `access_denied_burst` | satu pengguna 20 penolakan baca atau lebih dalam 10 menit                        | Coba-coba akses atau layar yang salah                      | Baris audit `ssk.duty_order.read_denied` dan `ssk.document.read_denied` pada rentang itu (berisi ID sumber, bukan isi)                                                | Hubungi pengguna lewat unitnya; bila tidak wajar, perlakukan sebagai insiden (bagian 11). Jangan memblokir akun tanpa keputusan pemilik |
| `ledger_mismatch`     | selisih buku nomor dan dokumen lebih dari 0                                      | **Cacat serius**: nomor tanpa surat atau surat tanpa nomor | Jangan menerbitkan lagi di unit itu; amankan log dan baris audit; jalankan ulang sinyalnya sekali untuk memastikan bukan pembacaan di tengah transaksi                | Laporkan ke pemilik segera. Jangan menyunting buku nomor dengan tangan. Pemulihannya keputusan pemilik (bagian 7)                       |

Peringatan di luar basis data:

- **Umur cadangan** (`ops/ssk-backup-age-check.sh`, gagal bila lebih dari 26 jam): periksa log layanan `backup` dan ruang disk; jalankan cadangan manual; kabari pemilik bila cadangan luar-host juga tertinggal. Artinya RPO terancam.
- **Kesiapan basis data** (`ops/synthetic-check.sh`, `databaseReachable` atau `circuitBreakerState`): `/api/v1/health` sengaja hanya liveness dan tetap menjawab 200 saat basis data mati; kesiapan dibaca dari `/api/v1/database/pool/health`. Periksa kontainer `postgres`, lalu log `cms`.
- **p95 waktu jawab baca** (NFR-01, 500 ms) hanya terukur bila ada penggores metrik (kueri di penerapan.md bagian 15); jika tidak, hanya `bun run ssk:load` di mesin lokal yang dapat mengukurnya, bukan di produksi.

Sinyal SRIKANDI dan tanda tangan `unknown` milik slice E2 dan belum ada.

## 11. Insiden

Pada kecurigaan kebocoran data pribadi, rahasia, atau berkas pindaian: **hentikan, laporkan ke pemilik, amankan bukti**. Rotasi rahasia dan pemberitahuan kepada pihak luar adalah pekerjaan pemilik.

1. **Jangan** menghapus, menimpa, atau merapikan log, baris audit, atau berkas yang terlibat. Salin baris log yang relevan ke berkas berizin 600 dengan waktu dan sumbernya.
2. **Batasi** hanya bila perlu dan hanya atas keputusan pemilik: menghentikan `cms` (`docker compose -p "$P" $F stop cms`) memutus semua pengguna; mencabut satu peran lebih sempit.
3. **Ukur** dari audit: tindakan dan ID sumber di `awcms_audit_events` (modul `ssk`) menunjukkan siapa membuka apa tanpa isinya. Pindaian memuat nama dan NIP (THR-012); anggap seluruh isi penyimpanan pindaian sebagai rahasia.
4. **Catat** garis waktu: kapan terdeteksi, oleh sinyal apa, apa yang dilakukan, siapa yang memutuskan. Sertakan versi rilis yang berjalan.
5. **Laporkan** ke pemilik dengan fakta terukur dan yang belum diketahui, tanpa dugaan. Penilaian dampak dan kewajiban pemberitahuan ada pada pemilik ([dpia.md](dpia.md), [threat-model.md](threat-model.md)).
6. Setelah selesai, perbaikan ditulis sebagai isu terpisah; runbook ini diperbarui bila prosedurnya ternyata kurang.

## 12. Dukungan pengguna

Operator tidak membuka isi surat untuk membantu pengguna. Periksa penyebab dari peran, penempatan, dan keadaan alur.

| Keluhan                                             | Penyebab yang paling mungkin                                                                                  | Cek                                                                                  | Tindakan                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Menu SSK tidak muncul atau `403 ACCESS_DENIED`      | Pengguna belum diberi peran `ssk_<peran>` atau peran itu belum memegang izinnya                               | Layar peran dan penugasan pengguna                                                   | Admin tenant menugaskan peran (bagian 6)                                                                    |
| Daftar kosong padahal ada data                      | Pengguna tidak punya masa kerja yang mencakup hari ini di sebuah kantor yang memiliki unit SSK, sehingga cakupan "unit" kosong | Data kepegawaian pengguna                                                            | SDM menempatkan pengguna di unitnya                                                                         |
| Formulir agenda atau ST diganti kalimat bahwa pengguna tidak tercatat bekerja di unit yang aktif | Pengguna tidak punya masa kerja yang mencakup hari ini, atau kantornya belum didaftarkan sebagai unit SSK atau unitnya sudah tidak aktif | Data kepegawaian pengguna; layar unit | SDM menempatkan pengguna di unitnya, atau admin lembaga mendaftarkan atau mengaktifkan unitnya |
| Pejabat tidak melihat tugas atau agenda unit yang ia pimpin | Ia belum ditetapkan sebagai pemegang jabatan unit itu, masa jabatannya belum mulai atau sudah habis, atau akunnya belum berperan `ssk_pejabat` | Layar pejabat unit; layar peran | Admin menetapkan pejabat atau Plh dengan dasar tertulis (SOP-002); langkah ini meminta kode MFA sekali lagi. Penempatan Plt atau Plh tidak perlu dipindahkan |
| `403 MFA_ENROLMENT_REQUIRED`, atau layar meminta autentikasi dua faktor | Akun memegang izin yang hanya dipegang pejabat atau admin lembaga dan belum mendaftarkan faktor kedua (OD-11) | Layar akun (`/admin/account`); `bun run security:readiness` menyebut jumlahnya per tenant | Pengguna mendaftarkan autentikator, lalu membuka kembali layarnya. Jangan mencabut tanda izinnya |
| Dialog kode autentikator muncul, tetapi pengguna tidak punya kode | Akun belum mendaftarkan faktor kedua; atau MFA belum dinyalakan di server, sehingga pendaftaran dijawab `MFA_DISABLED` | Layar akun (`/admin/account`); dua variabel MFA di penerapan.md langkah 3 | Pengguna mendaftarkan autentikator; operator menyalakan MFA bila belum |
| Pejabat atau admin tidak dapat masuk | Faktor kedua terdaftar, tetapi perangkatnya hilang | Kode pemulihan milik pengguna | Kode pemulihan, atau pengaturan ulang faktor oleh pemegang izin `identity_access.mfa_admin.reset`; jangan menurunkan syarat MFA |
| `503` saat mengunggah pindaian                      | Penyimpanan belum dikonfigurasi, konfigurasinya keliru, atau bucket atau direktorinya tidak terjangkau. Setelah lima kegagalan berturut-turut, bucket itu tidak dipanggil selama 30 detik | Bagian 8, `config:validate`, dan log `SSK file store request failed`                 | Operator memperbaiki konfigurasi, kunci, atau izin direktori                                                |
| Pindaian tidak dapat diunduh (`409 FILE_NOT_READY`) | Berkas masih `pending` di pemindaian                                                                          | Bagian 8 dan 10                                                                      | Menunggu pemindaian; kode alasannya di bagian 8. Berkas surat yang sudah dicabut tidak diperiksa lagi                |
| Pindaian ditolak oleh pemeriksaan                   | PDF-nya terkunci, memuat skrip, formulir, atau lampiran, rusak, atau memuat ancaman                           | Alasannya tampil di layar surat; kodenya di bagian 8                                 | Operator surat mengunggah pindaian lain. Bila layarnya menyebut ancaman: bagian 8                           |
| Pengajuan ditolak `MEMBER_CONFLICT`                 | Seorang pegawai sudah ditugaskan pada waktu yang sama di ST lain                                              | Penolakan dicatat di audit sebagai pengajuan ditolak dengan alasan `member_conflict` | Pembuat mengubah tanggal atau anggota; ini fungsi sistem (REQ-010)                                          |
| Surat terbit salah                                  | Isi atau pegawai salah                                                                                        | SOP-003                                                                              | Pejabat akhir mencabut (bagian 14), lalu ST baru                                                            |
| Permohonan data pribadi (akses, koreksi, hapus)     | Hak subjek data                                                                                               | SOP-004                                                                              | Ikuti SOP-004; batas waktu menunggu OD-10                                                                   |

## 13. Aplikasi tidak dapat dipakai, dan nomor manual darurat

- **Pada gangguan singkat** pekerjaan tugas menunggu; jangan menerbitkan surat resmi di luar SSK hanya karena sistem lambat. Pastikan dulu kesehatan (bagian 3, cek) dan baca log `cms`.
- **Pada gangguan panjang** surat dibuat dengan cara manual ([proses-dan-sop.md](proses-dan-sop.md), "Pengecualian": "Cara manual, dicatat menyusul"). Keputusan OD-03: **nomor manual harus dari urutan terpisah** dari urutan SSK, supaya tidak pernah ada dua surat bernomor sama.
  - **Awalan dan buku nomor darurat** belum ditetapkan: `(ditetapkan pemilik; belum ditetapkan)`. Pemilik menetapkannya **sebelum** produksi dibuka; jangan memakai nomor dari awalan SSK (`CONTOH/...` pada keadaan sekarang) dan jangan memilih awalan sendiri.
  - Buku nomor darurat adalah buku fisik atau berkas terpisah yang dipegang satu orang yang ditunjuk pemilik; tiap nomor dicatat dengan tanggal, jenis, dan unit.
  - **SSK belum dapat mencatat nomor manual** (pencatatan nomor SRIKANDI adalah slice E2). Sesudah pulih, naskah yang sudah bernomor darurat tidak dimasukkan ulang agar tidak mendapat nomor kedua; ia dicatat di buku darurat dan, bila perlu, diarsipkan lewat jalur arsip biasa. Cara menautkannya ke SSK adalah celah yang dicatat, bukan sesuatu yang dikerjakan operator dengan menulis ke basis data.
  - Buku nomor SSK menolak nomor yang sama dua kali (`UNIQUE` pada teks nomor), jadi urutan terpisah dengan awalan yang tidak pernah dipakai SSK juga melindungi dari bentrok.
- **Sesudah pulih:** lihat pemeriksaan di bagian 7; pastikan selisih buku nomor dan dokumen 0.

## 14. Pencabutan surat

- **Pelaku:** pejabat akhir, di layar dokumen (SOP-003). Pencabutan meminta alasan dan kode MFA sekali lagi; operator tidak mencabut lewat basis data.
- **Akibat teknis:** dokumen berstatus `revoked` dan nomornya menjadi `void` dengan alasannya di buku nomor. Nomor yang batal **tidak dipakai ulang**; ST pengganti mendapat nomor baru. Basis data menolak nomor batal tanpa dokumen yang dicabut, dan sebaliknya. Pencabutan tercatat sebagai `ssk.document.revoked` dengan kode dan hitungan saja.
- **Operator surat** menarik cetakan yang beredar dan memberi tahu pihak penerima; sistem tidak melakukannya.
- **Bila pencabutan lewat layar tidak mungkin** (misalnya pejabat akhir tidak dapat masuk): jangan mengubah baris. Pejabat pengganti ditetapkan lebih dulu (SOP-002), lalu ia mencabut.
- **Bila ST sudah terdaftar di SRIKANDI** (E2) pencabutan di sana pekerjaan terpisah; belum ada pada S1.

## 15. Ekspor keluar

Perintah, isi folder, dan langkah operator ada di [penerapan.md](penerapan.md) bagian 14. Foldernya memuat biaya dan NIP lengkap dan rahasia seluruhnya (OD-27, [ADR-SSK-0016](adr/0016-ekspor-keluar-memuat-biaya-dan-nip.md)). Pelakunya admin sistem yang ditunjuk pemilik. Ringkasnya:

1. Pasang volume terenkripsi milik instansi, lalu buka peran `awcms_ssk_export` untuk satu ekspor.
2. Jalankan `bun run ssk:export -- --tenant-id=<id> --operator-id=<id pengguna> --out=<folder baru>` lewat layanan `jobs-dedicated`, langsung ke volume itu. Ctrl-C menghentikannya; tunggu sampai perintahnya berakhir sendiri.
3. **Tutup peran itu segera**, juga bila ekspor gagal, dan akhiri sesinya yang masih terbuka. Pastikan tidak ada folder `.partial` yang tertinggal: ia masih bisa ada bila prosesnya dimatikan paksa, juga karena kehabisan memori, atau volumenya tidak bisa ditulis lagi.
4. Catat SHA-256 manifest di tempat lain dan periksa salinannya dengan `bun run ssk:export:verify -- --dir=<folder>`.
5. Lepas volume dari server. Musnahkan salinannya setelah 30 hari, kecuali jadwal retensi arsip instansi lebih panjang.

## 16. Rollback

| Keadaan                                      | Tindakan                                                                                                                                            | Pelaku        |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Rilis gagal sebelum migrasi                  | Kembali ke commit sebelumnya, bangun ulang, `up -d cms` ([penerapan.md](penerapan.md) langkah 10)                                                   | Operator      |
| Migrasi sudah berjalan lalu rilis bermasalah | **Berhenti.** Jangan mundur otomatis. Pemilik memutuskan: perbaiki maju dengan migrasi baru, atau pulihkan dari cadangan sebelum migrasi (bagian 7) | Pemilik       |
| Templat dengan blok Isi Surat Tugas atau Formulir SPD sudah terbit (sejak migrasi 9028) | Jangan memasang versi sebelum rilis itu. Versi lama melewati blok yang tidak dikenalnya: ia memberi nomor dan membekukan surat tanpa isi, dan cetakan ulang kehilangan isi formulirnya. Surat yang sudah terbit tetap utuh di basis data. Perbaiki maju | Pemilik |
| Jabatan pegawai sudah pernah dicatat lewat layar (sejak migrasi 9029) | Jangan memasang versi sebelum rilis itu. Versi lama tidak mengenal isian yang dibatalkan: pegawai itu terbaca dua kali di pemilih pegawai dan sebagai pelaksana ST, dan pangkat yang sudah dibatalkan dapat dibekukan pada surat baru. Ia juga mencetak isian unit lama setelah pegawai pindah, dan `security:readiness`-nya melaporkan hak INSERT dan UPDATE yang baru sebagai temuan. Datanya sendiri tetap utuh. Perbaiki maju | Pemilik |
| Surat berlogo sudah terbit (sejak migrasi 9033) | Jangan memasang versi sebelum rilis itu. Versi lama mencetak ulang surat itu tanpa logonya dan menerbitkan surat baru tanpa logo. Surat dan logonya tetap utuh di basis data. Perbaiki maju | Pemilik |
| Konfigurasi salah (variabel, batas memori)   | Kembalikan salinan sebelumnya, `up -d <layanan>` (bukan `restart`)                                                                                  | Operator      |
| Bootstrap salah isi                          | Perbaiki lewat layar unit; bukan dengan basis data                                                                                                  | Admin lembaga |
| Peringatan salah atau terlalu berisik        | Hapus entri jadwal `ssk:metrics:check`; pekerjaan tidak mengubah apa pun                                                                            | Operator      |

## 17. Yang belum ada

- Pembersih terjadwal untuk berkas yatim.
- Bucket pindaian di Cloudflare R2, kuncinya, pembuktiannya, dan cadangannya (OD-25; penerapan.md bagian 12).
- `clamd` di server mana pun dan jadwal `ssk:files:scan` (OD-26; penerapan.md bagian 13). Batas umur tanda tangannya sudah ditetapkan, 7 hari.
- Saluran dan penerima peringatan, penggores metrik, dan batas memori.
- Pola nomor resmi (OD-03), awalan dan buku nomor darurat, dan cara menautkan nomor manual ke SSK. Kode klasifikasi 094 belum dipakai di pola mana pun.
- Faktor kedua atau verifikasi ulang apa pun untuk akun operator surat (diterima pemilik sebagai risiko, OD-11). Kewajiban faktor kedua bagi pejabat dan admin lembaga ada di kode, tetapi belum pernah dijalankan di server.
- Isi daftar sumber dana dan kode rekening (OD-05): menunggu bagian keuangan dinas. Daftarnya sendiri ada di kode, belum dipasang di server.
- Berkas logo daerah dan logo UPTD yang resmi (OD-30): menunggu dinas. Tempat mengunggahnya ada di kode, belum dipasang di server.
- Uji ekspor keluar ke lingkungan kosong yang sebenarnya, dan pemeriksaan jadwal retensi arsip instansi untuk salinannya.
- Cadangan luar-host pertama dan satu latihan pemulihan yang berhasil di produksi: syarat membuka produksi, dikerjakan pemilik.
- Produksi belum dipasang; semua langkah di dokumen ini belum dijalankan di sana.

## Changelog

### 2026-12-25 - v0.1.21

- Bagian 4: migrasi tidak dijalankan selama ekspor keluar berjalan, karena ekspor memegang tabel yang sudah dibacanya. Bagian 9: memori `jobs-dedicated` diukur saat ekspor keluar berjalan, karena ekspor yang kehabisan memori meninggalkan foldernya (REQ-036, #314).

### 2026-12-25 - v0.1.20

- Bagian 15: Ctrl-C menghentikan ekspor dan menghapus foldernya; kapan folder `.partial` masih bisa tertinggal (REQ-036, #312).

### 2026-12-24 - v0.1.19

- Bagian 3: `security:readiness` tidak lagi gagal karena modul toko, sehingga setiap kegagalan kritis di luar dua yang selalu ada harus diselesaikan sebelum rilis. Diukur ulang pada basis data baru.

### 2026-12-24 - v0.1.18

- Bagian 12: keluhan baru, formulir agenda atau ST yang diganti kalimat bahwa pengguna tidak tercatat bekerja di unit yang aktif (REQ-001, REQ-006, #296).

### 2026-12-24 - v0.1.17

- Bagian 12: keluhan pejabat yang tidak melihat tugas kini mencakup agenda unit yang ia pimpin, dan menyebut bahwa penempatan Plt atau Plh tidak perlu dipindahkan (OD-31, #292).
- Bagian 6: agenda unit yang ia pimpin ikut disebut di antara yang tetap terbuka bagi pegawai yang pindah atau berhenti sampai jabatannya diakhiri.

### 2026-12-24 - v0.1.16

- Bagian 8: tabel kode alasan berkas yang ditolak, dengan yang dibaca operator surat di layarnya dan tindakan untuk tiap kode, dan arti berkas yang menunggu pada surat yang dicabut. Bagian 10: `scan_pending` tidak menghitung berkas itu. Bagian 12: keluhan tentang pindaian yang ditolak (REQ-027, #290).

### 2026-12-24 - v0.1.15

- Bagian 3: yang berubah pada rilis yang membawa migrasi 9034, dan mengapa `jobs` diganti bersama `cms` (REQ-027, #288).

### 2026-12-24 - v0.1.14

- Bagian 4: hasil latihan naik versi dari commit staging ke migrasi v0.3.0 (34 migrasi SSK) pada basis data sementara.

### 2026-12-23 - v0.1.13

- Bagian 2: langkah 12 baru, admin lembaga mengunggah logo kop surat sebelum surat pertama terbit (OD-30, #251).
- Bagian 3: yang dikerjakan sesudah rilis yang membawa migrasi 9033.
- Bagian 16: versi sebelum migrasi 9033 mencetak surat berlogo tanpa logonya.
- Bagian 17: berkas logo resminya belum ada.

### 2026-12-23 - v0.1.12

- Bagian 3: tiga langkah sesudah rilis yang membawa migrasi 9031 dan 9032, termasuk izin baca untuk empat peran yang tidak diisi bootstrap.
- Bagian 2: langkah 11 baru, admin lembaga dinas mengisi daftar sumber dana dan kode rekening.
- Bagian 1: baris OD-05 mengikuti keadaan kode.

### 2026-12-23 - v0.1.11

- Bagian 5: langkah 7 baru, setiap lembaga butuh adminnya sendiri karena admin dinas tidak melihat puskesmas dan UPTD.
- Bagian 3: cara membaca `security:readiness`, yang gagal karena bawaan template.
- Bagian 4: hasil latihan naik versi dari commit staging ke v0.2.0 pada basis data sementara.
- Bagian 1: bentuk daftar OD-05 sudah diputuskan. Dua nilai yang ditunggu dari pemilik ditambahkan, yaitu awalan nomor darurat (sebelumnya hanya di bagian 13) dan jadwal tinjauan register pejabat (OD-29).

### 2026-12-22 - v0.1.10

- Bagian 5: admin lembaga ditempatkan dengan masa kerja yang sudah mulai (#254).
- Bagian 6: apa yang berubah dan tidak berubah saat seseorang pindah atau berhenti, dan cara memutus aksesnya hari ini (#254).
- Bagian 12: penyebab daftar kosong adalah tidak adanya masa kerja yang mencakup hari ini, termasuk yang baru mulai nanti (#254).

### 2026-12-22 - v0.1.9

- Bagian 2 langkah 10 dan bagian 3: admin lembaga mencatat pangkat, jabatan, dan tingkat biaya pegawai sebelum surat pertama terbit (REQ-078, #249).
- Bagian 16: versi sebelum migrasi 9029 tidak dipasang lagi setelah satu jabatan dicatat lewat layar.

### 2026-12-22 - v0.1.8

- Bagian 2 langkah 9: alur persetujuan dan templat diterbitkan sebelum ST pertama, oleh dua admin.
- Bagian 3: templat yang sudah terbit tidak ikut berubah saat rilis.
- Bagian 16: jangan mundur ke versi sebelum susunan Lampiran I bila sudah ada surat yang terbit dengannya.

### 2026-12-22 - v0.1.7

- Bagian 1: baris OD-11 menyebut penegakannya (REQ-077) dan bahwa ia belum pernah dijalankan di server.
- Bagian 2 langkah 8: tanpa faktor kedua admin lembaga dan pejabat ditolak, tidak lagi sekadar diminta mendaftar.
- Bagian 3: langkah sebelum rilis yang membawa kewajiban itu.
- Bagian 12: baris dukungan untuk `403 MFA_ENROLMENT_REQUIRED`.
- Bagian 17: yang belum ada tinggal faktor kedua dan verifikasi ulang untuk akun operator, yang diterima pemilik sebagai risiko.

### 2026-12-22 - v0.1.6

- Bagian 1 dan 17: batas umur tanda tangan pemindai 7 hari, keputusan pemilik 22 Desember 2026 (OD-26). Yang belum ada tinggal `clamd` di server dan jadwal `ssk:files:scan`.

### 2026-12-22 - v0.1.5

- Bagian 1: baris OD-11 dan OD-05 (diputuskan, belum ada di kode), dan kode klasifikasi 094 pada baris OD-03.
- Bagian 2 langkah 8: syarat dua variabel MFA, layar akun, dan bahwa kode belum memaksa pejabat mendaftar.
- Bagian 7: kunci MFA tidak ikut cadangan basis data.
- Bagian 12: baris MFA dipisah menjadi dua keadaan yang berbeda; baris lama menyebut pejabat tanpa MFA tidak dapat masuk, padahal ia dapat.
- Bagian 17: tiga butir yang belum ada.

### 2026-12-22 - v0.1.4

- Bagian 8: penyimpanan pindaian berupa bucket privat (ADR-SSK-0015) atau direktori, dan cara membaca kegagalannya. Bagian 1, 12, dan 17 mengikuti.

### 2026-12-22 - v0.1.3

- Bagian 8: pemindai `clamd` (ADR-SSK-0008) dan tabel kode alasan berkas yang ditahan. Bagian 1, 9, 10, 12, dan 17 mengikuti: yang masih terbuka tinggal batas umur tanda tangan.

### 2026-12-22 - v0.1.2

- Bagian 15: ekspor keluar memuat biaya dan NIP lengkap dan memakai peran basis data sendiri yang dibuka untuk satu ekspor (ADR-SSK-0016). OD-27 keluar dari tabel keputusan terbuka di bagian 1.

### 2026-12-18 - v0.1.1

- Bootstrap menolak peran sistem: kode konflik baru `role_is_system` di bagian 5 (seperti setiap penulis pemberian akses, ia tidak pernah memberi peran sistem).

### 2026-12-18 - v0.1.0

- Versi awal (S1/26, isu #203): runbook operasi untuk rilis dan migrasi, bootstrap unit pertama dan admin lembaga pertama (`bun run ssk:bootstrap`), izin dan peran, cadangan, latihan dan pemulihan, berkas dan pemindai, batas memori, tanggapan peringatan S1/25, insiden, dukungan pengguna, nomor manual darurat, pencabutan, ekspor, dan rollback. OD-25, OD-26, OD-27, pola nomor resmi, saluran peringatan, batas memori, dan jam cadangan tetap terbuka.
