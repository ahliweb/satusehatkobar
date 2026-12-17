🇮🇩 Bahasa Indonesia · 🇬🇧 [English (source)](README.md)

<!-- i18n-source-hash: sha256:d2d0896811bbb0b796ccaba383d3f9d299a0d9c7b9d6cba52c8f95828ac884d1 -->

# `ssk`

Modul **Satu Sehat Kobar**, produk turunan untuk merencanakan kegiatan dan menerbitkan surat tugas (ST) yang disetujui di sebuah dinas kesehatan kabupaten. Kebutuhan, model data, dan matriks akses ada di [spesifikasi SSK](../../../../../docs/ssk/spec/) di akar repositori; berkas ini adalah peta kodenya. Modul berstatus `experimental`. Satu-satunya layar admin sejauh ini, `/admin/ssk-units` (unit, pejabat, dan wilayah kerja, slice S1/02), dibangun terhadap mock kontrak dan belum membaca server.

Slice S1/01 membangun kerangkanya: modul, sepuluh tabel, katalog izin, dua lapis otorisasi, dan tiga rute baca. Semua yang lain (membuat, menyetujui, menomori, dokumen) datang pada slice berikutnya di rencana slice S1 di [dokumen SSK](../../../../../docs/ssk/README.md).

## Yang sudah ada

- **Tabel** (`sql/9001`): `awcms_ssk_units`, `_office_holders`, `_agendas`, `_agenda_events`, `_duty_orders`, `_duty_order_members`, `_duty_order_rounds`, `_approval_steps`, `_approval_decisions`, `_documents`. Setiap tabel memakai `ENABLE` dan `FORCE ROW LEVEL SECURITY`, kunci asing tenant komposit, dan peran aplikasi tidak punya `DELETE`.
- **Izin** (`sql/9000`): hanya `ssk.duty_orders.read`, satu-satunya kunci yang sudah dijaga (`SSK_ENFORCED_PERMISSION_KEYS` di `domain/ssk-permissions.ts`). Platform mengharuskan seed, deskriptor modul, dan penjaga sama (`access:permissions:enforcement:check` menolak izin yang dideklarasikan tetapi tidak ditegakkan, dan uji paritas katalog izin menolak izin yang di-seed tetapi tidak dideklarasikan), sehingga setiap slice berikutnya menyemai kunci operasi yang dibangunnya di migrasinya sendiri. Ke-62 kunci [matriks akses](../../../../../docs/ssk/spec/access.yaml) sudah ada di `domain/ssk-permissions.ts`, yang dibaca penentu cakupan. `tests/ssk-permissions.test.ts` menyatukan spesifikasi, konstanta TypeScript, seed, dan deskriptor.
- **Rute**: `GET /api/v1/ssk/duty-orders`, `GET .../{dutyOrderId}`, dan `GET .../{dutyOrderId}/timeline`; kontraknya di `openapi/modules/ssk.openapi.yaml`.

## Otorisasi dua lapis

Tombol yang disembunyikan tidak melindungi apa pun, begitu pula pemeriksaan API saja. Kedua lapis memutuskan pertanyaan yang sama: ST mana yang boleh dibaca aktor ini?

1. **Lapis API.** `enterSskActorContext` (`application/ssk-actor-context.ts`) membaca peran aktor (peran tenant bernama `ssk_<id peran>`), menentukan cakupan yang diberikan tiap peran untuk izin itu (`domain/scope.ts`: `all`, `unit` beserta turunannya dalam lembaga yang sama, `own`, `step`, `duty_order`), lalu menyusun keterlihatan. `scopePredicate` di `application/duty-order-directory.ts` menyempitkan setiap kueri ke sana. Id di luar cakupan dijawab `404`, sama persis dengan id yang tidak ada, dan menulis baris audit `ssk.duty_order.read_denied` yang hanya memuat pengenal dan kode (`domain/ssk-audit.ts` menolak selain itu).
2. **Lapis basis data.** Fungsi yang sama menulis pengaturan lokal-transaksi (`ssk.actor_id`, `ssk.scope_all`, `ssk.scope_units`, `ssk.scope_own`, `ssk.scope_duty_orders`) dengan `set_config(..., true)`. Kebijakan di `sql/9002` membacanya lewat tiga fungsi bantu `STABLE`. Tanpa aktor, setiap tabel mengembalikan nol baris (gagal-tertutup). Fase penyelidikan mencari ST yang aktor ikuti sebagai anggota atau pegang langkahnya sebelum pengaturan cakupan ditulis, dengan predikat aktor yang eksplisit supaya tidak bergantung pada RLS untuk menyempitkan dirinya.

`tests/integration/ssk-rls.integration.test.ts` membuktikan, di bawah peran runtime dengan `FORCE ROW LEVEL SECURITY`, bahwa predikat API dan kebijakan mengembalikan baris yang sama untuk setiap aktor. `tests/integration/ssk-api.integration.test.ts` menjalankan handler nyata; ia berjalan di koneksi superuser, sehingga di sana lapis API yang menyaring.

## Penjaga di basis data

Pemicu (`SECURITY INVOKER`, `search_path` dipaku) menegakkan apa yang tidak bisa dilakukan kebijakan: peristiwa agenda, putaran, dan keputusan hanya-tambah; kolom identitas ST tidak pernah berubah; sebuah keputusan memerlukan langkah terbuka yang tepat, hash isi putaran, dan pengangkatan aktif milik pemutus sendiri, serta tidak boleh melanggar pemisahan tugas SOD-01 (bukan pembuat), SOD-02 (bukan pelaksana), atau SOD-03 (satu keputusan per putaran, kunci unik); isi dokumen tidak pernah berubah dan pembuatnya tidak boleh pemutus ST itu (SOD-04).

## Belum dibangun

Penulisan apa pun; alur persetujuan; penomoran dan templat (`policy_id`, `number_id`, dan `template_id` masih uuid biasa sampai S1/06 dan S1/19 menambah kunci asingnya); aturan tak-tumpang-tindih pemegang jabatan (S1/03); layar lain (yang sudah ada hanya `/admin/ssk-units`, yang menjangkau mock sampai slice S1/04 menyatukannya dengan rute); jadwal retensi (OD-09: kesepuluh tabel dipertanggungjawabkan di `BOUNDED_BY_DESIGN` dan tidak ada yang menghapusnya); pendaftaran MFA (OD-11, `requiresMfaEnrolment` belum diset). Detail menjawab `members` dan `destinations` sebagai daftar kosong dan `holderName` sebagai `null`, dengan label peran generik, sampai slice pemilik data itu selesai.

## Penyimpangan dari hulu

Setiap perubahan yang dibutuhkan modul ini pada berkas milik `ahliweb/awcms` dicantumkan di pull request yang memperkenalkannya, untuk dicatat pemilik di `AGENTS.md` (Bagian II, "Known local divergences").
