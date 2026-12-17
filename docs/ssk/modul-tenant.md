# Modul template per tenant SSK

## Metadata

- Version: `v0.2.1`
- Last updated: `2026-12-18`
- Changeset: `Baris modul ssk. Sebelumnya: Diterapkan di tenant staging 17 Desember 2026 atas pilihan pemilik: 23 modul nonaktif, 18 aktif. Sebelumnya: keputusan pemilik 15 Desember 2026, jawaban 403 diterima dan situs publik belum diputuskan.`

Halaman ini menjalankan akibat [ADR-SSK-0001](adr/0001-bangun-ulang-dari-awcms-one.md): modul template yang bukan bagian SSK dinonaktifkan per tenant sebelum deployment. Yang diubah hanya status modul untuk satu tenant. Tidak ada modul, tabel, migrasi, atau data yang dihapus, dan kode `apps/cms` tidak berubah.

## 1. Ringkasan

- Mekanismenya sudah ada di platform: modul `module_management`, lewat API `POST /api/v1/tenant/modules/{moduleKey}/disable`. Tidak ada kode yang perlu ditambah.
- Dari 41 modul terdaftar, 9 dipakai SSK, 2 adalah fondasi atau dependensi, 7 dipertahankan sementara menunggu keputusan pemilik, dan 23 tidak dipakai lalu dinonaktifkan.
- **Modul yang nonaktif dijawab 403 `MODULE_DISABLED`, bukan 404.** Persyaratan non-fungsional issue #151 menyebut 404. Platform tidak berperilaku begitu, dan perilaku platform tidak diubah. Lihat bagian 6.
- Menonaktifkan modul tidak melepas kodenya. Rute tetap terdaftar di aplikasi; yang berubah adalah jawabannya untuk tenant ini.

## 2. Mekanisme platform

| Hal | Perilaku | Berkas |
| --- | --- | --- |
| Status per tenant | Baris di `awcms_tenant_modules`. Tanpa baris berarti aktif. | `apps/cms/src/modules/module-management/application/tenant-module-lifecycle.ts` |
| Aturan menonaktifkan | Ditolak 409 bila modul inti (`CORE_MODULE_CANNOT_BE_DISABLED`) atau bila modul lain yang masih aktif bergantung padanya (`MODULE_REVERSE_DEPENDENCY_ACTIVE`). Alasan wajib diisi. | `apps/cms/src/modules/module-management/domain/tenant-module-lifecycle.ts` |
| Endpoint | `POST /api/v1/tenant/modules/{moduleKey}/disable` dan `.../enable`; daftar lewat `GET /api/v1/tenant/modules`. | `apps/cms/src/pages/api/v1/tenant/modules/[moduleKey]/disable.ts` |
| Izin | `module_management.tenant_modules.disable`, `.enable`, `.read`. Pemilik tenant memilikinya. | `apps/cms/src/modules/module-management/README.md` |
| Penegakan di rute | Penjaga akses menolak setiap rute modul yang nonaktif dengan 403 `MODULE_DISABLED` sebelum izin diperiksa. | `apps/cms/src/modules/identity-access/application/access-guard.ts` |
| Menu admin | Tautan modul nonaktif tidak dirender di sidebar. | `apps/cms/src/layouts/AdminLayout.astro` |
| Layar admin | Layar modul nonaktif tetap dapat dibuka (HTTP 200) tetapi merender keadaan ditolak, tanpa data. | `apps/cms/src/lib/auth/admin-screen.ts` |
| Data | Tidak disentuh. Hanya baris `awcms_tenant_modules` yang ditulis. | `apps/cms/src/modules/module-management/application/tenant-module-lifecycle.ts` |

Preset (`minimal`, `website`, `news_portal`, `back_office`) tidak dipakai. Preset menonaktifkan **setiap** modul yang tidak tercantum di dalamnya, sehingga tidak ada yang cocok dengan kebutuhan SSK. Membuat preset SSK berarti mengubah `apps/cms`, dan itu di luar cakupan issue ini.

## 3. Daftar modul

Sumber daftar: registri kode `apps/cms/src/modules/index.ts`. Kolom Kelas memakai salah satu dari empat nilai:

- `dipakai`: dipakai SSK menurut [blueprint.md](blueprint.md) bagian 5, [system-design.md](system-design.md), atau ADR SSK.
- `dependensi`: tidak disebut sebagai pemakaian langsung, tetapi modul yang dipakai atau platform bergantung padanya.
- `usulan dipertahankan`: penilaian, bukan fakta. Tetap aktif sampai pemilik memutuskan (bagian 7).
- `nonaktif`: tidak dipakai SSK dan tidak menjadi dependensi modul yang tetap aktif. Kolom Alasan memberi tanda "usulan" bila penilaiannya perlu dibenarkan pemilik.

| Modul | Kelas | Alasan |
| --- | --- | --- |
| `ssk` | dipakai | Modul produk Satu Sehat Kobar sendiri (ADR-SSK-0002), sejak S1/01 |
| `identity_access` | dipakai | Akun, sesi, MFA, peran, izin (blueprint bagian 5) |
| `tenant_admin` | dipakai | Tenant dan unit; `awcms_offices` menjadi dasar `awcms_ssk_units` |
| `hr_workforce` | dipakai | Sumber data pegawai, dibaca lewat port |
| `domain_event_runtime` | dipakai | Outbox peristiwa dan pekerja |
| `logging` | dipakai | Audit lewat `recordAuditEvent` |
| `push_delivery` | dipakai | Notifikasi perangkat, opsional dan mati sejak awal |
| `data_lifecycle` | dipakai | Retensi dan hak subjek data (dpia.md) |
| `media_library` | dipakai | Penyimpanan objek privat; dukungan PDF dirancang di ADR-SSK-0005 |
| `idn_admin_regions` | dipakai | Kode wilayah desa dan kelurahan di model data |
| `module_management` | dependensi | Modul inti; tanpanya modul tidak dapat diaktifkan lagi |
| `profile_identity` | dependensi | Dibutuhkan `identity_access` dan `hr_workforce` |
| `email` | usulan dipertahankan | Undangan akun mensyaratkan e-mail (system-design.md bagian 10, OD-13); `commerce` juga memakainya |
| `blog_content` | usulan dipertahankan | Situs publik profil `landing` membaca halaman dari sini; belum diputuskan apakah SSK memakai situs publik |
| `site_profile` | usulan dipertahankan | Sama: situs publik membaca profil situs |
| `seo_distribution` | usulan dipertahankan | Sama: pengalihan dan metadata situs publik; `site_profile` bergantung padanya |
| `theming` | usulan dipertahankan | Sama: tema situs publik |
| `tenant_domain` | usulan dipertahankan | Pemetaan domain untuk situs publik dan asal yang diizinkan |
| `visitor_analytics` | usulan dipertahankan | Situs publik mengirim statistik kunjungan ke sini; apakah SSK memerlukannya belum diputuskan |
| `commerce` | nonaktif | Toko; tidak ada kebutuhan SSK |
| `booking` | nonaktif | Reservasi sumber daya; tidak ada kebutuhan SSK |
| `procurement` | nonaktif | Pengadaan; tidak ada kebutuhan SSK |
| `inventory` | nonaktif | Buku stok; tidak ada kebutuhan SSK |
| `tax` | nonaktif | Perhitungan pajak; tidak ada kebutuhan SSK |
| `hr_commission` | nonaktif | Komisi penjualan; tidak ada kebutuhan SSK |
| `crm_leads` | nonaktif | Prospek pelanggan; tidak ada kebutuhan SSK |
| `crm_follow_up` | nonaktif | Tindak lanjut prospek; tidak ada kebutuhan SSK |
| `omnichannel_inbox` | nonaktif | Kotak masuk saluran pelanggan; tidak ada kebutuhan SSK |
| `telegram_engagement` | nonaktif | Percakapan pelanggan lewat Telegram; tidak ada kebutuhan SSK |
| `channel_accounts` | nonaktif | Akun saluran pelanggan; tidak ada kebutuhan SSK |
| `social_publishing` | nonaktif | Publikasi media sosial; tidak ada kebutuhan SSK |
| `whatsapp_delivery` | nonaktif | Pengiriman WhatsApp; integrasi eksternal SSK belum direncanakan |
| `telegram_delivery` | nonaktif | Pengiriman Telegram; integrasi eksternal SSK belum direncanakan |
| `website_engagement` | nonaktif | Formulir kontak situs; tidak ada kebutuhan SSK |
| `newsletter` | nonaktif | Daftar pelanggan buletin; tidak ada kebutuhan SSK |
| `comments` | nonaktif | Komentar publik; tidak ada kebutuhan SSK |
| `site_search` | nonaktif | Pencarian isi situs publik; tidak ada kebutuhan SSK |
| `omes_control` | nonaktif | Pusat kendali armada server lain; bukan bagian SSK |
| `workflow` | nonaktif | SSK memiliki alur persetujuan sendiri ([ADR-SSK-0003](adr/0003-ssk-memiliki-alur-persetujuan.md)) |
| `form_drafts` | nonaktif | Usulan: spesifikasi tidak menyebutnya; dapat diaktifkan lagi bila layar pengajuan ST memerlukan draf di server |
| `reporting` | nonaktif | Usulan: spesifikasi tidak menyebutnya; dasbor SSK dirancang di slice sendiri. Aktifkan lagi bila laporan bawaan diperlukan |
| `sync_storage` | nonaktif | Usulan: sinkronisasi luring tidak ada di spesifikasi; hanya `reporting` yang bergantung padanya, dan `reporting` ikut nonaktif |

Jumlah: 9 `dipakai`, 2 `dependensi`, 7 `usulan dipertahankan`, 23 `nonaktif`; total 41, sama dengan registri. Uji `tests/ssk-modul-tenant.test.mjs` menjaga daftar ini tetap lengkap terhadap registri dan urutan penonaktifan tetap sah terhadap dependensi.

## 4. Menonaktifkan di lingkungan lokal

Prasyarat: aplikasi `cms` berjalan di lokal dengan database yang sudah dimigrasi dan tenant yang sudah diinisialisasi ([deployment.md](../deployment.md), bagian "Local database"). Anda masuk sebagai pemilik tenant dan memegang token sesi.

```bash
# BASE_URL, TENANT_ID, dan TOKEN diisi dari lingkungan lokal Anda
BASE_URL=http://127.0.0.1:4321
TENANT_ID=<id tenant>
TOKEN=$(curl -s -X POST "$BASE_URL/api/v1/auth/login" \
  -H 'content-type: application/json' -H "x-awcms-tenant-id: $TENANT_ID" \
  -d '{"loginIdentifier":"<login pemilik>","password":"<kata sandi>"}' \
  | sed 's/.*"token":"\([^"]*\)".*/\1/')

# Urutan penting: modul yang bergantung pada modul lain dinonaktifkan lebih dulu
MODUL_NONAKTIF="commerce booking procurement inventory tax hr_commission crm_follow_up crm_leads omnichannel_inbox telegram_engagement channel_accounts social_publishing whatsapp_delivery telegram_delivery website_engagement newsletter comments site_search omes_control workflow form_drafts reporting sync_storage"

for k in $MODUL_NONAKTIF; do
  curl -s -o /dev/null -w "$k %{http_code}\n" -X POST \
    "$BASE_URL/api/v1/tenant/modules/$k/disable" \
    -H "authorization: Bearer $TOKEN" -H "x-awcms-tenant-id: $TENANT_ID" \
    -H 'content-type: application/json' \
    -d '{"reason":"Tidak dipakai SSK (issue #151)"}'
done
```

Setiap baris harus berakhir `200`. Kode `409` berarti ada modul aktif yang masih bergantung: periksa urutan, jangan memaksa. Jangan memasukkan modul kelas `dipakai`, `dependensi`, atau `usulan dipertahankan` ke daftar ini.

## 5. Memeriksa

```bash
# 1. Modul aktif yang tersisa harus 18 (9 dipakai, 2 dependensi, 7 usulan dipertahankan)
curl -s "$BASE_URL/api/v1/tenant/modules" \
  -H "authorization: Bearer $TOKEN" -H "x-awcms-tenant-id: $TENANT_ID" \
  | grep -o '"tenantEnabled":true' | wc -l

# 2. Rute modul nonaktif dijawab 403 MODULE_DISABLED
curl -s -w ' %{http_code}\n' "$BASE_URL/api/v1/commerce/products" \
  -H "authorization: Bearer $TOKEN" -H "x-awcms-tenant-id: $TENANT_ID"

# 3. Rute modul aktif tetap 200
curl -s -o /dev/null -w '%{http_code}\n' "$BASE_URL/api/v1/hr-workforce/employments" \
  -H "authorization: Bearer $TOKEN" -H "x-awcms-tenant-id: $TENANT_ID"
```

Menu admin diperiksa dengan membuka `/admin` dalam sesi pemilik dan menghitung tautan `/admin/...`: tautan modul nonaktif tidak ada.

## 6. Perilaku nyata yang berbeda dari harapan issue

| Harapan issue #151 | Yang terukur | Akibat |
| --- | --- | --- |
| Rute modul nonaktif menjawab 404, bukan 403 | API menjawab **403 `MODULE_DISABLED`** untuk pemanggil yang sudah masuk; 404 hanya untuk rute yang memang tidak ada. Pemanggil anonim lebih dulu menerima 401. | Jawaban 403 membocorkan bahwa modul itu ada di aplikasi, tetapi bukan isinya. Mengubahnya menjadi 404 berarti mengubah `apps/cms`. Pemilik menerima 403 pada 15 Desember 2026 (bagian 7) |
| Menu admin dan rute tidak tersedia | Tautan sidebar hilang. Layar admin modul nonaktif masih dapat dibuka dan menampilkan keadaan ditolak tanpa data. | Tidak ada tautan mati di menu. Layar yang dibuka lewat alamat langsung menampilkan penolakan, bukan 404 |
| Rute publik anonim modul nonaktif tidak tersedia | Tidak seragam: setiap modul memutuskan sendiri. Pendaftaran buletin (`/api/v1/newsletter/subscribe`) menjawab 200 generik tanpa menulis data. | Tidak ada eksposur data yang terukur, tetapi tidak ada jaminan umum untuk rute publik. Rute publik modul lain tidak diperiksa satu per satu |

Waktu mulai aplikasi tidak diukur sebelum dan sesudah. Menonaktifkan modul tidak melepas kodenya, sehingga tidak ada alasan teknis untuk perubahan, tetapi itu perkiraan, bukan hasil ukur.

## 7. Keputusan yang menjadi hak pemilik

Keputusan yang sudah diambil:

- **Jawaban 403 diterima** (pemilik, 15 Desember 2026, dialog pilihan baku). Modul nonaktif tetap menjawab 403 `MODULE_DISABLED`; tidak ada perubahan `apps/cms` untuk jawaban 404.

Yang masih terbuka:

- Apakah SSK memakai situs publik (profil `landing`). Pada 15 Desember 2026 pemilik memilih "belum diputuskan", sehingga keenam modulnya tetap aktif. Bila ya, enam modul situs publik kelas `usulan dipertahankan` tetap aktif. Bila tidak, nonaktifkan dengan perintah bagian 4 untuk `visitor_analytics site_profile seo_distribution theming tenant_domain blog_content` dalam urutan itu (urutan ini diperiksa uji terhadap dependensi, belum dijalankan di lokal).
- Apakah `email` tetap aktif. Tergantung OD-13 tentang undangan akun.
- Apakah tiga item bertanda "usulan" (`form_drafts`, `reporting`, `sync_storage`) tetap nonaktif.

## 8. Mundur

Mengaktifkan kembali tidak menghapus apa pun karena data tidak pernah disentuh. Aktifkan dalam urutan **terbalik** dari daftar bagian 4 (modul dependensi lebih dulu):

```bash
for k in $(printf '%s\n' $MODUL_NONAKTIF | tac); do
  curl -s -o /dev/null -w "$k %{http_code}\n" -X POST \
    "$BASE_URL/api/v1/tenant/modules/$k/enable" \
    -H "authorization: Bearer $TOKEN" -H "x-awcms-tenant-id: $TENANT_ID" \
    -H 'content-type: application/json' -d '{}'
done
```

Cara mundur lain: hapus lingkungan lokal dan buat ulang (data uji sintetis).

## 9. Hasil pemeriksaan lokal, 15 Desember 2026

Lingkungan: PostgreSQL 18.7 kosong dengan 437 migrasi, `cms` dalam mode pengembangan, satu tenant sintetis. Seluruh langkah dijalankan lewat API di atas.

| Pemeriksaan | Hasil |
| --- | --- |
| Sebelum: modul aktif | 41 dari 41 |
| Menonaktifkan 23 modul sesuai urutan bagian 4 | 23 jawaban 200 |
| Sesudah: modul aktif | 18 dari 41; yang tersisa persis kelas `dipakai`, `dependensi`, dan `usulan dipertahankan` |
| `GET /api/v1/commerce/products`, `/booking/resources`, `/reports/tenant-activity` | 403 `MODULE_DISABLED` |
| `GET /api/v1/hr-workforce/employments`, `/hr-workforce/settings`, `/users`, `/blog/posts` | 200 |
| Tautan `/admin/...` di sidebar | 109 sebelum, 46 sesudah; tidak ada tautan baru |
| `/admin/commerce-categories` | 200 dengan keadaan ditolak (`categories-denied`) |
| Menonaktifkan modul inti atau yang bergantung pada modul aktif (`module_management`, `tenant_admin`, `identity_access`, `logging`, `profile_identity`, `domain_event_runtime`, `hr_workforce`) | Semua 409; 41 modul tetap aktif |
| Aktifkan kembali dalam urutan terbalik | 23 jawaban 200; 41 dari 41 aktif; `GET /api/v1/commerce/products` kembali 200 |
| Data tetap ada | Satu kategori sintetis dibuat saat aktif, dibaca 403 saat nonaktif, dan terbaca lagi setelah diaktifkan kembali |

## 10. Penerapan di staging, 17 Desember 2026

Dijalankan atas pilihan pemilik (dialog pilihan baku) di tenant sintetis staging (`https://ssk-staging.dinkes.top`). Daftar dan urutannya sama dengan bagian 4. Bedanya hanya tempat menjalankan: skrip dijalankan di dalam wadah `cms` terhadap `http://127.0.0.1:4321`, dengan kata sandi pemilik dibaca dari berkas rahasia di server lewat stdin, tidak pernah dicetak. Token tidak dicetak, dan sesi ditutup di akhir.

| Pemeriksaan | Hasil |
| --- | --- |
| Sebelum: modul aktif | 41 dari 41 |
| Menonaktifkan 23 modul sesuai urutan bagian 4 | 23 jawaban 200 |
| Sesudah: modul aktif | 18 aktif, 23 nonaktif |
| `GET /api/v1/commerce/products`, `/booking/resources`, `/reports/tenant-activity` | 403 `MODULE_DISABLED` (sebelumnya 200) |
| `GET /api/v1/hr-workforce/employments`, `/users`, `/blog/posts` | 200 |
| Kesehatan publik `/api/v1/health` | 200 |

Keenam modul situs publik dan `email` tetap aktif karena keputusannya masih terbuka (bagian 7). Produksi belum dipasang; langkah yang sama dijalankan di tenant produksi setelah tenant itu dibuat. Mundur: bagian 8.

## Changelog

### 2026-12-18 - v0.2.1

- Baris modul ssk.

### 2026-12-17 - v0.2.0

- Bagian 10: penerapan di tenant staging atas pilihan pemilik. 23 modul nonaktif dengan jawaban 200, 18 tetap aktif, rute modul nonaktif dijawab 403 `MODULE_DISABLED`.

### 2026-12-15 - v0.1.1

- Keputusan pemilik dicatat: jawaban 403 diterima; situs publik belum diputuskan dan keenam modulnya tetap aktif.

### 2026-12-15 - v0.1.0

- Versi awal: daftar 41 modul, prosedur penonaktifan dan pembalikan, dan hasil pemeriksaan lokal (issue #151).
