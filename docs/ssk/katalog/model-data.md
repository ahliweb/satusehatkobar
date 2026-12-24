# Katalog model data

> Dihasilkan dari `docs/ssk/spec/data-model.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

Kelas: S0 publik, S1 internal, S2 pribadi, S3 pribadi spesifik. Tabel ini belum ada di database.

## Kolom bersama setiap tabel

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `id` | uuid | wajib | S1 | kunci utama, gen_random_uuid() |
| `tenant_id` | uuid | wajib | S1 | FK awcms_tenants; kunci gabungan (tenant_id, id) di setiap tabel |
| `created_at` | timestamptz | wajib | S1 | waktu server |
| `created_by` | uuid | wajib | S1 | FK awcms_tenant_users |

## Aturan retensi

| ID | Aturan |
| --- | --- |
| RET-ST | Usulan 5 tahun aktif + 5 tahun inaktif sejak ST selesai. Menunggu jadwal retensi arsip resmi (OD-09). |
| RET-AGENDA | Usulan 2 tahun aktif + 3 tahun inaktif. Menunggu jadwal retensi arsip resmi (OD-09). |
| RET-MASTER | Selama dirujuk dokumen yang masih disimpan; versi lama tidak dihapus lebih dulu. |
| RET-TAMU | Belum ditetapkan pemilik (OD-22). Usulan: nomor HP dan tanda tangan dihapus lebih dulu daripada baris kunjungan; rekap angka tetap. Foto tamu dihapus lebih dulu lagi (RET-FOTO-TAMU). Penghapusan otomatis mati sampai diputuskan. |
| RET-FOTO-TAMU | Keputusan pemilik 17 Desember 2026: foto tamu dihapus lebih dulu daripada nomor HP dan tanda tangan, yang dihapus lebih dulu daripada baris kunjungan. Jumlah hari (ditetapkan pemilik; belum ditetapkan), mengikuti OD-22 dan OD-09. Yang dihapus gambarnya; baris metadata tetap sebagai bukti penghapusan. Penghapusan otomatis mati sampai jumlah hari diputuskan. |
| RET-LEDGER | Sama dengan dokumen terlama di buku nomor; tidak pernah dihapus per baris. |

## awcms_ssk_units

Lapisan SSK di atas awcms_offices; satu baris per unit organisasi.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, office_id); UNIQUE (tenant_id, letter_code) untuk unit aktif.
- **Kebutuhan:** REQ-001, REQ-006, REQ-049, REQ-030, REQ-038, REQ-064, REQ-077, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `office_id` | uuid | wajib | S1 | FK awcms_offices; hierarki dibaca dari parent_office_id |
| `institution_office_id` | uuid | wajib | S1 | unit puncak lembaga (dinas atau UPTD); dasar cakupan lembaga |
| `unit_kind` | text | wajib | S1 | salah satu unit_kinds di spec/organization.yaml; jenis induk diperiksa trigger |
| `org_level` | text | wajib | S1 | dinas, puskesmas, rumah_sakit, uptd; diturunkan dari unit_kind dan menentukan kebijakan alur |
| `letter_code` | text | wajib | S1 | kode unit pada nomor surat |
| `letterhead_address` | text | opsional | S0 | alamat pada kop; wajib untuk unit puncak lembaga |
| `letterhead_contact` | text | opsional | S0 | telepon, pos-el, dan laman pada kop |
| `logo_media_id` | uuid | opsional | S0 | tidak dipakai dan selalu kosong; logo tersimpan di awcms_ssk_logos (REQ-080, ADR-SSK-0017) |
| `status` | text | wajib | S1 | active, inactive |
| `row_version` | integer | wajib | S1 | kunci optimistik unit; naik pada setiap perubahan |
| `service_area_version` | integer | wajib | S1 | kunci optimistik himpunan wilayah kerja unit, terpisah dari row_version |

## awcms_ssk_logos

Logo daerah dan logo UPTD pada kop surat, beserta gambarnya (ADR-SSK-0017).

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** Paling banyak satu logo berlaku untuk daerah dan satu untuk setiap UPTD (indeks unik parsial). Sebuah baris tidak pernah dihapus dan gambarnya tidak pernah berubah; yang berubah hanya bahwa ia berhenti berlaku (trigger). Mengganti logo menambah baris baru, yang selalu ditulis sedang berlaku. Logo daerah hanya ditulis aktor yang cakupannya memuat unit tingkat dinas, logo UPTD hanya oleh aktor yang cakupannya memuat UPTD itu; yang membaca setiap aktor SSK tenant itu, karena logonya tercetak pada surat yang dibacanya. Surat menunjuk logonya dengan id dan sidik jari di content_snapshot.
- **Kebutuhan:** REQ-080

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `unit_id` | uuid | opsional | S1 | FK awcms_ssk_units, unit puncak lembaga selain dinas (trigger); kosong = logo daerah |
| `media_type` | text | wajib | S0 | image/png atau image/jpeg, ditetapkan dari isi berkas |
| `width_px` | integer | wajib | S0 | 1 sampai 4000 (batas teknis) |
| `height_px` | integer | wajib | S0 | 1 sampai 4000 (batas teknis) |
| `content` | bytea | wajib | S0 | isi berkas, paling besar 1 MiB (batas teknis) |
| `content_sha256` | text | wajib | S0 | sidik jari content, dihitung database |
| `retired_at` | timestamptz | opsional | S1 | berhenti berlaku; terisi bersama retired_by |
| `retired_by` | uuid | opsional | S1 | FK awcms_tenant_users; siapa yang mengganti atau melepasnya |

## awcms_ssk_staff_positions

Pangkat dan jabatan bertanggal seorang pegawai; orangnya tetap milik hr_workforce dan profile_identity.

- **Kelas:** S2
- **Retensi:** RET-MASTER
- **Aturan:** Masa berlaku tidak tumpang tindih per employment_id di antara baris yang tidak dibatalkan (EXCLUDE). Isinya hanya tambah (trigger): jabatan baru menutup baris yang mencakup tanggal mulainya dan berlaku sampai jabatan berikutnya yang sudah tercatat; baris dengan tanggal mulai yang sama, dan baris yang mulai sesudahnya untuk unit lain, dibatalkan (voided_at), tidak dihapus. Tanggal mulai tidak lebih awal daripada hari pegawai masuk ke unitnya sekarang, dan bila hari ia meninggalkan unit itu sudah tercatat, lebih awal daripada hari itu (aplikasi). Sebuah baris hanya dihitung selama pegawai bekerja di unit yang dicatatnya. Yang menulis hanya admin lembaga tempat pegawai itu bekerja sekarang: lembaganya diperiksa API dan database, izinnya oleh API. Tidak dapat dibaca peran worker maupun peran ekspor, jadi ekspor keluar tidak membawanya (sql/9026, sql/9027).
- **Kebutuhan:** REQ-007, REQ-051, REQ-035, REQ-078, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `employment_id` | uuid | wajib | S2 | FK awcms_hr_employments; nama dan NIP dibaca lewat port, tidak disalin |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units; unit tempat pegawai bekerja saat dicatat, diturunkan server; trigger menolak unit lain |
| `rank_grade` | text | opsional | S2 | pangkat dan golongan; kosong untuk non-ASN |
| `position_title` | text | wajib | S2 | nama jabatan resmi |
| `travel_class` | text | wajib | S1 | A, B, atau C menurut Perbup 2/2024 Pasal 7; dicetak pada SPD |
| `effective_from` | date | wajib | S1 | mulai berlaku |
| `effective_to` | date | opsional | S1 | akhir eksklusif; kosong = masih berlaku |
| `voided_at` | timestamptz | opsional | S1 | dibatalkan karena diganti isian lain; terisi bersama voided_by |
| `voided_by` | uuid | opsional | S1 | FK awcms_tenant_users; siapa yang menggantinya |

## awcms_ssk_office_holders

Siapa memegang jabatan penyetuju apa, dalam kapasitas apa, dan kapan.

- **Kelas:** S2
- **Retensi:** RET-MASTER
- **Aturan:** Satu pemegang definitif per (unit_id, role_key) pada satu waktu (EXCLUDE). Plt dan Plh mendahului definitif selama masa berlakunya.
- **Kebutuhan:** REQ-002, REQ-003, REQ-013, REQ-017, REQ-050, REQ-031, REQ-054, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units |
| `role_key` | text | wajib | S1 | unit_head, secretary, admin_head, finance_verifier, final_approver, commitment_officer (penanda tangan SPD; OD-04) |
| `tenant_user_id` | uuid | wajib | S2 | FK awcms_tenant_users |
| `capacity` | text | wajib | S1 | definitive, acting_vacant (Plt), acting_absent (Plh) |
| `decree_ref` | text | wajib | S1 | nomor keputusan atau surat perintah |
| `effective_from` | timestamptz | wajib | S1 | mulai berlaku |
| `effective_to` | timestamptz | opsional | S1 | wajib untuk Plt dan Plh |
| `revoked_at` | timestamptz | opsional | S1 | diakhiri lebih awal |
| `revoke_reason` | text | opsional | S1 | wajib bila revoked_at terisi |

## awcms_ssk_approval_policies

Versi kebijakan alur persetujuan per tingkat organisasi.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, org_level, version). Baris terbit tidak dapat diubah (trigger).
- **Kebutuhan:** REQ-014, REQ-032

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `org_level` | text | wajib | S1 | dinas, puskesmas, rumah_sakit, uptd |
| `version` | integer | wajib | S1 | naik satu per terbit |
| `status` | text | wajib | S1 | draft, published, retired |
| `effective_from` | date | opsional | S1 | wajib saat terbit |
| `published_by` | uuid | opsional | S1 | berbeda dari created_by (CHECK) |
| `published_at` | timestamptz | opsional | S1 | waktu terbit; terisi bersama effective_from dan published_by |

## awcms_ssk_approval_policy_steps

Langkah-langkah satu versi kebijakan.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (policy_id, step_no). Tepat satu is_final per kebijakan, berada paling akhir, dan condition-nya always (CHECK dan trigger terbit).
- **Kebutuhan:** REQ-014, REQ-016, REQ-021, REQ-032, REQ-040

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `policy_id` | uuid | wajib | S1 | FK awcms_ssk_approval_policies |
| `step_no` | smallint | wajib | S1 | urutan mulai 1 |
| `role_key` | text | wajib | S1 | jabatan yang memutuskan |
| `unit_source` | text | wajib | S1 | own_unit, parent_unit, institution |
| `condition` | text | wajib | S1 | always, has_cost, atau from_subunit |
| `is_final` | boolean | wajib | S1 | langkah pejabat akhir |
| `max_wait_work_days` | smallint | opsional | S1 | batas tunggu dalam hari kerja (Senin sampai Jumat) untuk penanda terlambat; kosong berarti 2 hari kerja (OD-07); CHECK >= 1 |

## awcms_ssk_agendas

Kegiatan yang direncanakan unit.

- **Kelas:** S1
- **Retensi:** RET-AGENDA
- **Aturan:** CHECK (ends_at > starts_at). Tidak ada DELETE untuk awcms_app; pembatalan adalah status.
- **Kebutuhan:** REQ-001, REQ-002, REQ-003, REQ-004, REQ-005, REQ-033, REQ-048, REQ-081, REQ-082

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units, unit penyelenggara |
| `title` | text | wajib | S1 | paling banyak 200 karakter |
| `description` | text | opsional | S1 | tanpa data pribadi; dijelaskan di petunjuk isian |
| `starts_at` | timestamptz | wajib | S1 | disimpan UTC, ditampilkan WIB |
| `ends_at` | timestamptz | wajib | S1 | setelah starts_at |
| `location_text` | text | wajib | S1 | nama tempat |
| `region_code` | text | opsional | S0 | kode wilayah dari idn_admin_regions |
| `region_dataset_id` | uuid | opsional | S0 | versi dataset saat divalidasi |
| `status` | text | wajib | S1 | draft, proposed, confirmed, cancelled, completed |
| `row_version` | integer | wajib | S1 | kunci optimistis |

## awcms_ssk_agenda_events

Riwayat status agenda; hanya tambah.

- **Kelas:** S1
- **Retensi:** RET-AGENDA
- **Aturan:** UPDATE dan DELETE ditolak (REVOKE dan trigger).
- **Kebutuhan:** REQ-001, REQ-002, REQ-004, REQ-036, REQ-081, REQ-082

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `agenda_id` | uuid | wajib | S1 | FK awcms_ssk_agendas |
| `from_status` | text | opsional | S1 | kosong untuk baris pertama |
| `to_status` | text | wajib | S1 | status hasil |
| `reason` | text | opsional | S1 | wajib untuk kembalikan dan batal |

## awcms_ssk_duty_orders

Surat Tugas dan statusnya; isi yang diajukan berada di putaran.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (tenant_id, tracking_code). CHECK (basis_text IS NOT NULL OR agenda_id IS NOT NULL) sejak in_review. Perubahan status hanya lewat fungsi transisi ALG-002. Status signed ditolak dari permintaan pengguna mana pun; pemindai (peran worker tanpa pengguna) menulisnya sesudah dan dalam transaksi yang sama dengan dokumen ST-nya; worker tidak dapat mengubah kolom lain atau menulis status lain (sql/9034).
- **Kebutuhan:** REQ-004, REQ-005, REQ-006, REQ-010, REQ-011, REQ-012, REQ-013, REQ-019, REQ-027, REQ-028, REQ-051, REQ-033, REQ-081, REQ-082

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `tracking_code` | text | wajib | S1 | kode pelacakan acak, bukan nomor surat |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units, unit pembuat |
| `agenda_id` | uuid | opsional | S1 | FK awcms_ssk_agendas |
| `agenda_snapshot` | jsonb | opsional | S1 | judul, waktu, lokasi saat disalin |
| `title` | text | wajib | S1 | perihal |
| `task_text` | text | wajib | S1 | uraian tugas |
| `basis_text` | text | opsional | S1 | dasar penugasan; wajib bila tanpa agenda |
| `starts_on` | date | wajib | S2 | tanggal mulai |
| `ends_on` | date | wajib | S2 | tanggal selesai, >= starts_on |
| `depart_from` | text | opsional | S1 | tempat berangkat pada SPD; wajib bila has_cost |
| `transport_mode` | text | opsional | S1 | alat angkut pada SPD; wajib bila has_cost |
| `has_cost` | boolean | wajib | S1 | diturunkan server dari baris biaya |
| `status` | text | wajib | S1 | draft, in_review, returned, approved, issued, signed, rejected, cancelled, revoked |
| `current_round` | smallint | wajib | S1 | 0 sebelum diajukan |
| `row_version` | integer | wajib | S1 | kunci optimistis; naik pada setiap perubahan oleh pengguna, tidak saat pemindai menandatangani ST |
| `cancel_reason` | text | opsional | S1 | alasan pembatalan, 10 sampai 1000 karakter; terisi hanya bila status cancelled |
| `cancelled_at` | timestamptz | opsional | S1 | waktu pembatalan; terisi bersama alasan dan pembatal, tidak berubah lagi |
| `cancelled_by` | uuid | opsional | S1 | FK awcms_tenant_users; pembatal harus pembuat ST |

## awcms_ssk_duty_order_members

Pelaksana ST.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (duty_order_id, employment_id). Paling banyak satu is_lead.
- **Kebutuhan:** REQ-007, REQ-010, REQ-018

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `duty_order_id` | uuid | wajib | S1 | FK awcms_ssk_duty_orders |
| `employment_id` | uuid | wajib | S2 | FK awcms_hr_employments |
| `is_lead` | boolean | wajib | S1 | ketua tim |
| `sort_no` | smallint | wajib | S1 | urutan cetak |

## awcms_ssk_duty_order_destinations

Tujuan berurutan.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (duty_order_id, sort_no). Tanggal berada dalam rentang ST (trigger).
- **Kebutuhan:** REQ-008, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `duty_order_id` | uuid | wajib | S1 | FK awcms_ssk_duty_orders |
| `sort_no` | smallint | wajib | S1 | urutan perjalanan |
| `place_text` | text | wajib | S1 | nama tempat tujuan |
| `region_code` | text | opsional | S0 | kode wilayah |
| `arrive_on` | date | wajib | S2 | tanggal tiba |
| `leave_on` | date | wajib | S2 | >= arrive_on |

## awcms_ssk_budget_codes

Daftar bersama sumber dana dan kode rekening yang boleh dipakai pada baris biaya ST.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, kind, code), juga terhadap butir nonaktif; UNIQUE (tenant_id, kind, lower(code)) di antara butir aktif, sehingga kode yang salah huruf besar kecilnya dapat dinonaktifkan lalu diganti. Jenis dan kode tidak pernah berubah dan butir tidak pernah dihapus (trigger); yang berubah hanya keterangan dan status. Yang menulis hanya aktor yang cakupannya memuat unit tingkat dinas; yang membaca setiap aktor SSK tenant itu. Paling banyak 500 butir per jenis (batas teknis, diperiksa API).
- **Kebutuhan:** REQ-079, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `kind` | text | wajib | S1 | funding_source atau account_code |
| `code` | text | wajib | S1 | teks yang disalin ke baris biaya dan dicetak pada SPD; paling panjang 80 karakter untuk sumber dana, 40 untuk kode rekening |
| `name` | text | wajib | S1 | keterangan yang dibaca pembuat ST saat memilih |
| `status` | text | wajib | S1 | active, inactive |
| `row_version` | integer | wajib | S1 | kunci optimistis |

## awcms_ssk_duty_order_cost_lines

Rincian rencana biaya SPD.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** quantity > 0; unit_price >= 0; amount = round(quantity * unit_price, 2) sebagai kolom GENERATED. Sumber dana dan kode rekening sebuah baris baru harus aktif di awcms_ssk_budget_codes (trigger, REQ-079); baris yang sudah tersimpan tidak diperiksa ulang oleh database. Tidak dapat dibaca peran worker. Ekspor keluar membawanya lewat peran basis data tersendiri awcms_ssk_export (REQ-034, ADR-SSK-0016, sql/9027).
- **Kebutuhan:** REQ-009, REQ-034, REQ-079, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `duty_order_id` | uuid | wajib | S1 | FK awcms_ssk_duty_orders |
| `line_no` | smallint | wajib | S1 | urutan baris dalam rincian; UNIQUE (duty_order_id, line_no) |
| `member_id` | uuid | opsional | S2 | FK awcms_ssk_duty_order_members; kosong = biaya bersama |
| `component` | text | wajib | S1 | daily_allowance, transport, lodging, representation, other |
| `funding_source` | text | wajib | S1 | salinan code dari daftar bersama, jenis funding_source (REQ-079) |
| `account_code` | text | opsional | S1 | salinan code dari daftar bersama, jenis account_code (REQ-079) |
| `quantity` | numeric(8,2) | wajib | S1 | volume |
| `unit_label` | text | wajib | S1 | hari, malam, kali, orang |
| `unit_price` | numeric(14,2) | wajib | S2 | melintasi API sebagai string |
| `amount` | numeric(14,2) | wajib | S2 | dihitung database |

## awcms_ssk_duty_order_rounds

Satu pengajuan; cuplikan tersamar yang ditinjau. NIP lengkap dan angka biaya tersimpan terpisah di awcms_ssk_duty_order_round_parts.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (duty_order_id, round_no). Tidak dapat diubah setelah dibuat. CHECK menolak cuplikan yang memuat employeeNumber atau costs. policy_id harus versi yang berlaku pada hari pengajuan menurut WIB (trigger). Langkah putaran dibentuk trigger dari fungsi awcms_ssk_approval_plan (ALG-003) pada transaksi yang sama.
- **Kebutuhan:** REQ-007, REQ-011, REQ-013, REQ-020

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `duty_order_id` | uuid | wajib | S1 | FK awcms_ssk_duty_orders |
| `round_no` | smallint | wajib | S1 | mulai 1 |
| `policy_id` | uuid | wajib | S1 | versi kebijakan yang dipakai |
| `snapshot` | jsonb | wajib | S2 | isi ST tanpa NIP lengkap dan tanpa biaya: nama, NIP tersamar (nipMasked), pangkat, jabatan, unit, dan lembaga (institutionName) pelaksana saat itu |
| `content_sha256` | text | wajib | S1 | sidik jari JSON kanonis dari isi LENGKAP (cuplikan tersamar, NIP lengkap, dan biaya disatukan kembali) |
| `changed_sections` | text[] | wajib | S1 | bagian isi yang berbeda dari putaran sebelumnya: basics, members, destinations, costs; kosong pada putaran 1 |

## awcms_ssk_duty_order_round_parts

Isi putaran yang dipisah dari cuplikan karena dibaca dengan izin sendiri (REQ-034, REQ-035); hanya tambah.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (round_id, part_kind). Ditulis bersama putarannya pada transaksi yang sama oleh pembuat putaran, tidak diubah dan tidak dihapus. Bagian costs hanya terbaca bila permintaan membuka konteks dengan izin biaya; bagian identities hanya dengan ssk.documents.read. Tidak dapat dibaca peran worker. Ekspor keluar membawa kedua bagian lewat peran basis data tersendiri awcms_ssk_export (REQ-034, REQ-035, ADR-SSK-0016, sql/9027).
- **Kebutuhan:** REQ-049, REQ-034, REQ-035

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `round_id` | uuid | wajib | S1 | FK awcms_ssk_duty_order_rounds |
| `duty_order_id` | uuid | wajib | S1 | salinan dari putaran untuk kebijakan RLS |
| `part_kind` | text | wajib | S1 | costs atau identities |
| `content` | jsonb | wajib | S2 | costs: {lines, total}; identities: [{sortNo, employeeNumber, budgetCodes}] dengan NIP lengkap dan akun yang dibebani tanpa jumlah uang (ALG-009); budgetCodes tidak ada pada putaran yang diajukan sebelum blok formulir SPD ada |

## awcms_ssk_approval_steps

Langkah nyata satu putaran.

- **Kelas:** S1
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (round_id, step_no). Paling banyak satu langkah open per putaran (indeks unik parsial). Pasangan (round_id, duty_order_id) harus cocok dengan putarannya (kunci asing gabungan).
- **Kebutuhan:** REQ-013, REQ-014, REQ-015, REQ-016, REQ-017, REQ-020, REQ-021, REQ-022, REQ-040, REQ-037, REQ-082

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `round_id` | uuid | wajib | S1 | FK awcms_ssk_duty_order_rounds |
| `duty_order_id` | uuid | wajib | S1 | FK awcms_ssk_duty_orders; salinan dari putaran agar kebijakan RLS memeriksa langkah tanpa memutar lewat tabel putaran |
| `step_no` | smallint | wajib | S1 | urutan |
| `role_key` | text | wajib | S1 | jabatan |
| `unit_id` | uuid | wajib | S1 | unit tempat jabatan dicari |
| `state` | text | wajib | S1 | waiting, open, approved, returned, rejected, skipped, closed |
| `skip_reason` | text | opsional | S1 | no_cost, not_subunit, atau same_officer; hanya untuk skipped |
| `opened_at` | timestamptz | opsional | S1 | dasar hitung lama tunggu |
| `planned_holder_id` | uuid | opsional | S1 | FK awcms_ssk_office_holders; pemegang jabatan yang direncanakan saat putaran dibentuk (Plt dan Plh mendahului definitif); kosong untuk langkah dilewati |

## awcms_ssk_approval_decisions

Buku keputusan; hanya tambah.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (step_id). UNIQUE (round_id, decided_by) menegakkan SOD-03. Trigger menolak pembuat dan pelaksana (SOD-01, SOD-02) serta content_sha256 yang berbeda dari putaran.
- **Kebutuhan:** REQ-013, REQ-017, REQ-018, REQ-019, REQ-036, REQ-077, REQ-081, REQ-082

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `round_id` | uuid | wajib | S1 | FK awcms_ssk_duty_order_rounds |
| `step_id` | uuid | wajib | S1 | FK awcms_ssk_approval_steps |
| `decided_by` | uuid | wajib | S2 | FK awcms_tenant_users |
| `office_holder_id` | uuid | wajib | S1 | jabatan yang dipakai; bukti kapasitas |
| `decision` | text | wajib | S1 | approve, return, reject |
| `reason` | text | opsional | S1 | wajib untuk return dan reject |
| `content_sha256` | text | wajib | S1 | isi yang dilihat pemutus |

## awcms_ssk_number_sequences

Pencacah nomor per unit, jenis, dan tahun.

- **Kelas:** S1
- **Retensi:** RET-LEDGER
- **Aturan:** UNIQUE (tenant_id, unit_id, document_type, year). Baris diambil lewat upsert yang menaikkan last_value satu per satu sehingga dua penerbitan serentak bergiliran. Trigger menolak kenaikan selain satu, penurunan, penghapusan, dan perubahan pola; pemeriksaan tertunda saat commit menolak pencacah yang tidak sama dengan nomor tertinggi yang tertulis (tanpa celah).
- **Kebutuhan:** REQ-023

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `created_by` | uuid | wajib | S1 | FK awcms_tenant_users; hanya id pembuat deret, bukan nama |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units |
| `document_type` | text | wajib | S1 | st atau spd |
| `year` | smallint | wajib | S1 | tahun WIB saat terbit |
| `last_value` | integer | wajib | S1 | hanya naik |
| `pattern` | text | wajib | S1 | pola nomor, termasuk kode klasifikasi arsip (jalur kertas: 094, OD-03); pola resminya belum ditetapkan pemilik |

## awcms_ssk_document_numbers

Buku nomor; setiap nomor yang pernah dipakai, termasuk yang batal.

- **Kelas:** S1
- **Retensi:** RET-LEDGER
- **Aturan:** UNIQUE (sequence_id, value) dan UNIQUE (tenant_id, formatted). Tidak ada DELETE; hanya issued ke void, bersama pencabutan naskahnya dengan alasan yang sama. Trigger menolak nomor yang melompati pencacah ([NUMBER_GAP]) dan perubahan selain itu ([NUMBER_FROZEN]).
- **Kebutuhan:** REQ-023, REQ-024, REQ-028, REQ-060

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `sequence_id` | uuid | wajib | S1 | FK awcms_ssk_number_sequences |
| `unit_id` | uuid | wajib | S1 | salinan unit deret; dijaga sama oleh kunci komposit agar kebijakan menjangkau unit |
| `created_by` | uuid | wajib | S1 | FK awcms_tenant_users; hanya id pengambil nomor, bukan nama |
| `voided_at` | timestamptz | opsional | S1 | waktu batal; terisi bersama void_reason |
| `value` | integer | wajib | S1 | nomor urut |
| `formatted` | text | wajib | S1 | nomor surat lengkap |
| `status` | text | wajib | S1 | issued atau void |
| `void_reason` | text | opsional | S1 | wajib bila void |

## awcms_ssk_document_templates

Versi templat naskah ST dan SPD.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, document_type, version). Baris terbit tidak dapat diubah. published_by berbeda dari created_by (CHECK).
- **Kebutuhan:** REQ-025, REQ-029, REQ-049, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `document_type` | text | wajib | S1 | st atau spd |
| `version` | integer | wajib | S1 | naik satu per terbit |
| `status` | text | wajib | S1 | draft, published, retired |
| `body` | jsonb | wajib | S1 | blok terstruktur dengan daftar placeholder tertutup; bukan HTML bebas. Blok duty_form hanya pada ST dan travel_form hanya pada SPD (CHECK, sql/9028) |
| `legal_basis` | text | wajib | S0 | peraturan yang diikuti bentuknya, misalnya Perbup 7/2025 Lampiran I |
| `signer_title` | text | opsional | S1 | sebutan penerbit SPD: Pejabat Pembuat Komitmen atau Pengguna Anggaran/Kuasa Pengguna Anggaran (OD-04); hanya untuk SPD |
| `effective_from` | date | opsional | S1 | wajib saat terbit; naskah memakai versi terbit dengan effective_from terbesar yang tidak melewati tanggal naskah |
| `published_by` | uuid | opsional | S1 | FK awcms_tenant_users |
| `published_at` | timestamptz | opsional | S1 | waktu terbit; terisi bersama effective_from dan published_by |

## awcms_ssk_documents

Naskah terbit; satu ST dan satu SPD per pelaksana.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (duty_order_id, document_type, member_id) untuk dokumen yang tidak dicabut. Kolom isi tidak dapat diubah (trigger).
- **Kebutuhan:** REQ-013, REQ-023, REQ-025, REQ-026, REQ-027, REQ-028, REQ-049, REQ-050, REQ-033, REQ-035, REQ-052, REQ-053, REQ-058, REQ-059, REQ-080, REQ-081

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `duty_order_id` | uuid | wajib | S1 | FK awcms_ssk_duty_orders |
| `round_id` | uuid | wajib | S1 | putaran yang disetujui |
| `document_type` | text | wajib | S1 | st atau spd |
| `member_id` | uuid | opsional | S2 | wajib untuk spd |
| `number_id` | uuid | wajib | S1 | FK awcms_ssk_document_numbers |
| `template_id` | uuid | wajib | S1 | versi templat |
| `content_snapshot` | jsonb | wajib | S2 | nilai akhir semua placeholder termasuk penanda tangan |
| `content_sha256` | text | wajib | S1 | sidik jari |
| `dated_on` | date | wajib | S1 | tanggal naskah |
| `issuance_mode` | text | wajib | S1 | paper, ssk_sign, atau srikandi; dibekukan saat terbit |
| `verification_code` | text | opsional | S1 | 128 bit acak untuk kode QR; wajib pada ssk_sign |
| `status` | text | wajib | S1 | issued, signed, revoked |
| `revoke_reason` | text | opsional | S1 | wajib bila revoked; 10 sampai 1000 karakter |
| `revoked_by` | uuid | opsional | S2 | FK awcms_tenant_users; pemegang jabatan penyetuju akhir yang mencabut |
| `revoked_at` | timestamptz | opsional | S1 | terisi bersama revoked_by dan status revoked |

## awcms_ssk_document_files

Pindaian bertanda tangan; hanya metadata, isi berkas di penyimpanan privat.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** Berkas pengganti menambah baris; yang lama ditandai superseded. Unduhan hanya lewat aplikasi setelah scan_status clean. Hanya INSERT dan UPDATE; seluruh kolom beku kecuali empat kolom hasil pemindaian (scan_status, scanned_at, scan_reason, superseded_at); tanpa DELETE. Pemindai adalah peran worker tanpa pengguna; ia hanya dapat mengubah keempat kolom itu (sql/9025). Berkas yang menunggu adalah yang pending, belum superseded, dan dokumennya belum dicabut; hanya itu yang dinilai pemindai, dihitung pemantauan, dan ditunggu ekspor keluar (REQ-027).
- **Kebutuhan:** REQ-013, REQ-027, REQ-053, REQ-057

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `document_id` | uuid | wajib | S1 | FK awcms_ssk_documents |
| `storage_key` | text | wajib | S2 | kunci acak ke bucket privat; isi berkasnya memuat nama, NIP, dan tanda tangan |
| `document_content_sha256` | text | wajib | S1 | content_sha256 dokumen saat berkas diunggah; mengikat berkas ke isi persis yang diterbitkan, dijaga trigger |
| `file_sha256` | text | wajib | S1 | sidik jari isi asli; UNIQUE (document_id, file_sha256) menolak unggahan ulang isi yang sama |
| `byte_size` | integer | wajib | S1 | paling besar 10485760 |
| `file_kind` | text | wajib | S1 | scan (pindaian), unsigned_pdf, atau signed_pdf; unggahan lewat API selalu scan |
| `scan_status` | text | wajib | S1 | pending, clean, rejected; lahir pending, hanya pemindai yang mengubahnya, sekali |
| `scanned_at` | timestamptz | opsional | S1 | waktu hasil pemindaian; terisi bersama scan_status selain pending, ditulis sekali |
| `scan_reason` | text | opsional | S1 | kode pendek alasan penolakan (misalnya script, fingerprint_mismatch, infected); kosong selama berkas ditahan; bukan isi, nama berkas, atau tanda tangan |
| `superseded_at` | timestamptz | opsional | S1 | digantikan unggahan baru; berkas bersih hanya digantikan pemindai, dan hanya selama ada berkas bersih lain yang berlaku |
| `created_by` | uuid | wajib | S1 | FK awcms_tenant_users; hanya id pengunggah, bukan nama |
| `created_at` | timestamptz | wajib | S1 | waktu unggah |

## awcms_ssk_unit_service_areas

Desa atau kelurahan yang menjadi wilayah kerja puskesmas, pustu, atau poskesdes.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, village_code) untuk puskesmas (indeks parsial). Wilayah pustu dan poskesdes harus termasuk wilayah puskesmas induknya (trigger).
- **Kebutuhan:** REQ-039

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units |
| `unit_kind` | text | wajib | S1 | salinan jenis unit untuk batasan unik parsial |
| `village_code` | text | wajib | S0 | kode desa atau kelurahan dari idn_admin_regions, misalnya 62.01.01.2005 |
| `region_dataset_id` | uuid | wajib | S0 | versi dataset saat divalidasi |

## awcms_ssk_neighborhoods

RW dan RT, yang tidak ada dalam data wilayah nasional.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, scope_path). RT wajib berinduk RW di desa yang sama, kecuali desa tanpa RW (parent_id kosong).
- **Kebutuhan:** REQ-043

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `village_code` | text | wajib | S0 | kode desa atau kelurahan |
| `level` | text | wajib | S1 | rw atau rt |
| `number` | text | wajib | S1 | nomor tiga digit |
| `parent_id` | uuid | opsional | S1 | FK awcms_ssk_neighborhoods, RW induk |
| `scope_path` | text | wajib | S1 | jalur wilayah, misalnya 62.01.01.2005.RW001.RT002; dihitung server |
| `status` | text | wajib | S1 | active, inactive |

## awcms_ssk_stakeholders

Akses satu akun luar ke satu jenjang dan wilayah, selama masa tertentu.

- **Kelas:** S2
- **Retensi:** RET-MASTER
- **Aturan:** effective_to wajib. Satu akses berlaku per akun pada satu waktu (EXCLUDE). Trigger menolak akun yang memiliki peran internal (SOD-08).
- **Kebutuhan:** REQ-042, REQ-046, REQ-047

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `tenant_user_id` | uuid | wajib | S2 | FK awcms_tenant_users; akun dibuat lewat undangan |
| `level` | text | wajib | S1 | salah satu stakeholder_levels di spec/organization.yaml |
| `scope_path` | text | opsional | S1 | jalur wilayah; kosong hanya untuk jenjang nasional |
| `institution_name` | text | wajib | S1 | nama lembaga, misalnya Pemerintah Desa Contoh |
| `position_title` | text | wajib | S2 | jabatan orangnya |
| `basis_ref` | text | wajib | S1 | nomor surat penunjukan atau permohonan |
| `effective_from` | date | wajib | S1 | mulai berlaku |
| `effective_to` | date | wajib | S1 | akhir masa jabatan atau penunjukan |
| `revoked_at` | timestamptz | opsional | S1 | diakhiri lebih awal |
| `revoke_reason` | text | opsional | S1 | wajib bila revoked_at terisi |

## awcms_ssk_agenda_shares

Ringkasan agenda yang ditulis khusus untuk pihak luar; bukan salinan agenda internal.

- **Kelas:** S1
- **Retensi:** RET-AGENDA
- **Aturan:** Satu pembagian aktif per agenda. Pernyataan privasi wajib benar (CHECK). Isi terbit tidak diubah; perbaikan = tarik lalu bagikan ulang.
- **Kebutuhan:** REQ-041, REQ-042, REQ-044, REQ-047, REQ-048

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `agenda_id` | uuid | wajib | S1 | FK awcms_ssk_agendas berstatus confirmed |
| `public_title` | text | wajib | S1 | judul untuk pihak luar; tidak terisi otomatis dari judul internal |
| `public_note` | text | opsional | S1 | yang perlu disiapkan warga atau perangkat desa |
| `starts_at` | timestamptz | wajib | S1 | disalin dari agenda saat dibagikan |
| `ends_at` | timestamptz | wajib | S1 | disalin dari agenda saat dibagikan |
| `place_text` | text | wajib | S1 | tempat yang boleh diketahui pihak luar |
| `contact_unit_id` | uuid | wajib | S1 | unit yang dapat dihubungi; bukan nama orang |
| `privacy_confirmed` | boolean | wajib | S1 | pernyataan bahwa ringkasan tidak mengungkap kondisi kesehatan warga |
| `status` | text | wajib | S1 | published atau withdrawn |
| `withdraw_reason` | text | opsional | S1 | wajib bila withdrawn; terlihat penerima |

## awcms_ssk_agenda_share_targets

Wilayah tujuan sebuah pembagian.

- **Kelas:** S1
- **Retensi:** RET-AGENDA
- **Aturan:** UNIQUE (share_id, scope_path). Target berada di dalam wilayah kerja lembaga pembuat (trigger).
- **Kebutuhan:** REQ-041, REQ-042, REQ-043, REQ-044

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `share_id` | uuid | wajib | S1 | FK awcms_ssk_agenda_shares |
| `scope_path` | text | wajib | S1 | kabupaten, kecamatan, desa, RW, atau RT |

## awcms_ssk_share_acknowledgements

Tanda terima jadwal oleh perangkat wilayah; hanya tambah.

- **Kelas:** S2
- **Retensi:** RET-AGENDA
- **Aturan:** UNIQUE (share_id, stakeholder_id). UPDATE dan DELETE ditolak.
- **Kebutuhan:** REQ-045

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `share_id` | uuid | wajib | S1 | FK awcms_ssk_agenda_shares |
| `stakeholder_id` | uuid | wajib | S2 | FK awcms_ssk_stakeholders; jabatan dan wilayah dibaca dari sana |

## awcms_ssk_issuance_modes

Jalur naskah yang berlaku bagi satu lembaga, berversi dan bertanggal.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, unit_id, document_type, version). Baris terbit tidak dapat diubah. published_by berbeda dari created_by (CHECK). srikandi_adapter api hanya bila kredensialnya terpasang.
- **Kebutuhan:** REQ-052, REQ-063

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units, unit puncak lembaga |
| `document_type` | text | wajib | S1 | st atau spd; SPD tetap paper (OD-18, diputuskan) |
| `version` | integer | wajib | S1 | naik satu per terbit |
| `mode` | text | wajib | S1 | paper, ssk_sign, srikandi |
| `srikandi_adapter` | text | wajib | S1 | none, manual, api |
| `decree_ref` | text | wajib | S1 | dasar keputusan pemakaian jalur |
| `status` | text | wajib | S1 | draft, published, retired |
| `effective_from` | date | wajib | S1 | mulai berlaku |
| `published_by` | uuid | opsional | S1 | FK awcms_tenant_users |

## awcms_ssk_signature_requests

Satu upaya tanda tangan elektronik atas satu dokumen; hasilnya, bukan rahasianya.

- **Kelas:** S2
- **Retensi:** RET-ST
- **Aturan:** Paling banyak satu permintaan aktif per dokumen (indeks unik parsial). Tidak ada kolom OTP atau passphrase, dan tidak akan ditambahkan. Baris selesai tidak dapat diubah (trigger).
- **Kebutuhan:** REQ-054, REQ-055, REQ-056, REQ-057, REQ-059

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `document_id` | uuid | wajib | S1 | FK awcms_ssk_documents |
| `office_holder_id` | uuid | wajib | S1 | jabatan yang dipakai menandatangani |
| `signer_email` | text | wajib | S2 | e-mail dinas yang terdaftar di BSrE; NIK tidak disimpan |
| `state` | text | wajib | S1 | ready, otp_sent, signing, verifying, signed, failed, unknown, cancelled |
| `unsigned_file_id` | uuid | wajib | S1 | FK awcms_ssk_document_files |
| `signed_file_id` | uuid | opsional | S1 | FK awcms_ssk_document_files; wajib bila signed |
| `certificate_serial` | text | opsional | S1 | dari hasil verifikasi |
| `certificate_name` | text | opsional | S2 | nama pada sertifikat, dicocokkan dengan pejabat |
| `signed_at` | timestamptz | opsional | S1 | waktu dari stempel waktu tanda tangan |
| `failure_code` | text | opsional | S1 | kode galat tanpa isi permintaan |

## awcms_ssk_archive_registrations

Keadaan satu naskah terhadap SRIKANDI.

- **Kelas:** S1
- **Retensi:** RET-ST
- **Aturan:** UNIQUE (document_id). UNIQUE (tenant_id, external_number) bila terisi. Nomor yang tercatat tidak diubah; koreksi menambah catatan audit.
- **Kebutuhan:** REQ-060, REQ-061, REQ-062, REQ-063

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `document_id` | uuid | wajib | S1 | FK awcms_ssk_documents |
| `purpose` | text | wajib | S1 | issue (naskah dibuat di SRIKANDI) atau file (naskah SSK diarsipkan) |
| `state` | text | wajib | S1 | waiting, sending, registered, failed, unknown, cancelled |
| `external_number` | text | opsional | S1 | nomor naskah atau registrasi dari SRIKANDI |
| `external_ref` | text | opsional | S1 | ID dari antarmuka SRIKANDI bila memakai api |
| `correlation_key` | text | wajib | S1 | kunci tetap untuk mencari kiriman sebelumnya |
| `attempts` | smallint | wajib | S1 | jumlah pengiriman |
| `recorded_by` | uuid | opsional | S1 | operator pada jalur manual |
| `last_error` | text | opsional | S1 | kode galat tanpa isi naskah |

## awcms_ssk_guestbook_points

Satu tempat penerimaan tamu pada satu unit, dengan pengaturan QR dan kata sandinya.

- **Kelas:** S1
- **Retensi:** RET-MASTER
- **Aturan:** UNIQUE (tenant_id, unit_id, name). password_hash wajib bila password_enabled (CHECK) dan dikosongkan saat dimatikan. qr_token_hash UNIQUE; mengganti QR menaikkan qr_version. Unit boleh berjenis apa pun dalam lembaga admin.
- **Kebutuhan:** REQ-064, REQ-065, REQ-067, REQ-068

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `unit_id` | uuid | wajib | S1 | FK awcms_ssk_units; tingkat dan lembaga diturunkan dari unit |
| `name` | text | wajib | S1 | misalnya Lobi Dinas Kesehatan |
| `location_text` | text | opsional | S1 | letak titik di gedung |
| `status` | text | wajib | S1 | active, inactive |
| `self_service_enabled` | boolean | wajib | S1 | pengisian mandiri lewat QR aktif atau tidak |
| `self_service_opens_at` | time | opsional | S1 | jam mulai pengisian mandiri, zona waktu tenant |
| `self_service_closes_at` | time | opsional | S1 | jam tutup pengisian mandiri; juga saat kunjungan terbuka ditandai pulang tidak tercatat |
| `password_enabled` | boolean | wajib | S1 | kata sandi titik diminta sebelum formulir |
| `password_hash` | text | opsional | S1 | argon2id; tidak pernah dikembalikan API atau ditulis ke log |
| `password_set_at` | timestamptz | opsional | S1 | kapan kata sandi terakhir diganti |
| `qr_token_hash` | text | wajib | S1 | SHA-256 dari token acak 128 bit; token utuh hanya ada di kode QR |
| `qr_version` | integer | wajib | S1 | naik setiap QR diganti |
| `signature_required` | boolean | wajib | S1 | tanda tangan wajib |
| `ask_identity_type` | boolean | wajib | S1 | menanyakan jenis identitas, bukan nomornya |
| `ask_group_size` | boolean | wajib | S1 | menanyakan jumlah orang |
| `notify_host` | boolean | wajib | S1 | memberi tahu pegawai yang dituju |
| `row_version` | integer | wajib | S1 | kunci optimistis |

## awcms_ssk_guest_visits

Satu baris buku tamu; kolom minimum mengikuti buku tamu kertas yang dipakai dinas.

- **Kelas:** S2
- **Retensi:** RET-TAMU
- **Aturan:** UNIQUE (tenant_id, point_id, visit_date, daily_number); nomor diambil dari pencacah per titik per hari dalam transaksi yang sama dan tidak dipakai ulang. departed_at >= arrived_at (CHECK). Tidak dihapus per baris oleh pengguna; batal = status cancelled.
- **Kebutuhan:** REQ-065, REQ-066, REQ-067, REQ-069, REQ-070, REQ-071, REQ-072, REQ-073, REQ-074, REQ-075

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `point_id` | uuid | wajib | S1 | FK awcms_ssk_guestbook_points |
| `visit_date` | date | wajib | S1 | Hari/Tanggal; zona waktu tenant |
| `daily_number` | integer | wajib | S1 | No. |
| `arrived_at` | timestamptz | wajib | S1 | Waktu Datang; jam server |
| `departed_at` | timestamptz | opsional | S1 | Waktu Pulang |
| `guest_name` | text | wajib | S2 | Nama Tamu |
| `origin_institution` | text | wajib | S1 | Instansi/Asal |
| `position_title` | text | opsional | S2 | Jabatan; boleh kosong untuk warga tanpa jabatan |
| `phone_e164` | text | wajib | S2 | Nomor HP/WA dinormalkan ke +62; disamarkan di setiap daftar |
| `purpose_category` | text | wajib | S1 | coordination, administrative_service, delivery, monitoring_visit, consultation, other |
| `purpose_text` | text | wajib | S2 | Keperluan/Kegiatan; dapat memuat hal pribadi, jadi S2 |
| `visited_unit_id` | uuid | wajib | S1 | FK awcms_ssk_units; unit titik atau unit di bawahnya |
| `host_tenant_user_id` | uuid | opsional | S2 | Pejabat/Pegawai yang Dituju bila dikenali |
| `host_text` | text | opsional | S2 | yang dituju sebagai teks; wajib bila host_tenant_user_id kosong (CHECK) |
| `group_size` | integer | opsional | S1 | jumlah orang |
| `identity_type` | text | opsional | S1 | ktp, employee_card, other, none; nomor identitas tidak disimpan |
| `channel` | text | wajib | S1 | staff atau qr |
| `guest_session_hash` | text | opsional | S1 | hash sesi tamu pembuat; dasar pulang mandiri |
| `privacy_notice_version` | integer | wajib | S1 | versi pemberitahuan privasi yang disetujui |
| `status` | text | wajib | S1 | on_site, completed, departure_unrecorded, cancelled |
| `cancel_reason` | text | opsional | S1 | wajib bila cancelled |
| `row_version` | integer | wajib | S1 | kunci optimistis |

## awcms_ssk_guest_signatures

Tanda tangan tamu; hanya metadata, gambar di penyimpanan privat.

- **Kelas:** S2
- **Retensi:** RET-TAMU
- **Aturan:** Satu baris per kunjungan. Unduhan hanya lewat alamat bertanda tangan berumur singkat untuk pemegang ssk.guest_contacts.read. PNG paling besar 200 KB setelah base64.
- **Kebutuhan:** REQ-069

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `visit_id` | uuid | wajib | S1 | FK awcms_ssk_guest_visits, UNIQUE |
| `storage_key` | text | wajib | S2 | kunci acak ke bucket privat |
| `file_sha256` | text | wajib | S1 | sidik jari gambar |
| `signed_by_staff` | boolean | wajib | S1 | tamu tidak dapat menggores layar; petugas mencatatnya |

## awcms_ssk_guest_photos

Foto tamu, wajib untuk setiap kunjungan; hanya metadata, gambar di penyimpanan privat.

- **Kelas:** S2
- **Retensi:** RET-FOTO-TAMU
- **Aturan:** Satu baris per kunjungan, dibuat dalam transaksi yang sama dengan baris kunjungan; kunjungan tanpa foto tidak tersimpan. Unduhan hanya lewat alamat bertanda tangan berumur singkat untuk pemegang ssk.guest_photos.read, dan setiap pembukaan dicatat di jejak audit. Tidak ada tautan publik, tidak masuk daftar, rekap, cetakan, ekspor, atau isi peristiwa. JPEG paling besar 400 KB setelah base64 (usulan teknis, dikunci saat Gerbang 9). Tidak ada pengenalan atau pencocokan wajah: tidak ada kolom templat, vektor, atau identitas hasil pengenalan. Foto tidak dikoreksi; foto yang salah orang berarti kunjungan dibatalkan dan dicatat ulang. Penghapusan awal mengosongkan storage_key dan mengisi deleted_at; baris tetap.
- **Kebutuhan:** REQ-074, REQ-075, REQ-076

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `visit_id` | uuid | wajib | S1 | FK awcms_ssk_guest_visits, UNIQUE |
| `storage_key` | text | opsional | S2 | kunci acak ke bucket privat; terisi selama deleted_at kosong (CHECK) |
| `content_type` | text | wajib | S1 | image/jpeg |
| `size_bytes` | integer | wajib | S1 | ukuran gambar |
| `file_sha256` | text | wajib | S1 | sidik jari gambar |
| `captured_by` | text | wajib | S1 | staff (petugas memotret tamu di meja) atau guest (tamu memotret dirinya lewat QR); sama dengan saluran kunjungan |
| `captured_at` | timestamptz | wajib | S1 | jam server saat gambar diterima |
| `deleted_at` | timestamptz | opsional | S1 | kapan gambar dihapus oleh retensi awal |

## awcms_ssk_guest_visit_events

Riwayat koreksi, pembatalan, dan pulang satu kunjungan.

- **Kelas:** S2
- **Retensi:** RET-TAMU
- **Aturan:** Hanya tambah. Koreksi menyimpan nama kolom dan nilai lamanya.
- **Kebutuhan:** REQ-073

| Kolom | Tipe | Wajib | Kelas | Catatan |
| --- | --- | --- | --- | --- |
| `visit_id` | uuid | wajib | S1 | FK awcms_ssk_guest_visits |
| `event_type` | text | wajib | S1 | corrected, cancelled, checked_out, departure_unrecorded |
| `changed_fields` | jsonb | opsional | S2 | nama kolom dan nilai lama |
| `reason` | text | opsional | S1 | wajib untuk corrected dan cancelled |
| `actor_kind` | text | wajib | S1 | staff, guest, atau system |
