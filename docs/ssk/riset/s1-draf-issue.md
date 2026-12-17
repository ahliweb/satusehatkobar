# Draf issue Fase S1

## Metadata

- Version: `v0.1.1`
- Last updated: `2026-12-17`
- Changeset: `Batas tunggu langkah menjadi `max_wait_work_days`, bawaan 2 hari kerja (OD-07). Sebelumnya: Draf 26 issue S1/01 sampai S1/26 dari backlog, dengan REQ, TST, dan artefak dari spesifikasi.`

Draf ini menjabarkan Fase S1 di [backlog.md](../backlog.md) menjadi isi issue. **Issue-nya belum dibuat di GitHub.** Pemilik produk memilih pada 15 Desember 2026 untuk membuatnya setelah [Gerbang 9](../gerbang-9.md) lolos, dari spesifikasi yang sudah diperbarui (#152). Tidak ada kode yang boleh ditulis dari draf ini sebelum itu.

REQ, TST, layar, tabel, izin, operasi, algoritma, dan ancaman diambil dari `docs/ssk/spec/requirements.yaml` pada 15 Desember 2026. Bila spesifikasi berubah karena keputusan atau uji (#152), daftar ini disusun ulang dari spesifikasi, bukan disunting tangan.

## 1. Cara issue dibuat dari draf ini

Setiap issue memakai templat `.github/ISSUE_TEMPLATE/tugas.yml` dan memuat:

- **Tujuan** satu kalimat, dari draf ini.
- **REQ dan TST**: skenario Given/When/Then disalin apa adanya dari [katalog kebutuhan](../katalog/kebutuhan.md) menjadi kriteria penerimaan.
- **Artefak** menurut tahap: layar untuk 11.1; tabel, izin, operasi, algoritma, dan ancaman untuk 11.2; layar dan operasi untuk 11.3.
- **Tidak dikerjakan** dan **ketergantungan**, dari draf ini.
- **Definition of Done**: [definisi selesai tingkat issue](k08-paket-tinjauan.md) §1, yang disepakati pemilik pada 15 Desember 2026, ditambah Definition of Done templat.

## 2. Kriteria penerimaan bersama per tahap

| Tahap | Bukti yang diminta |
| --- | --- |
| 11.1 layar | Setiap TST dijalankan terhadap `bun run ssk:mock`; axe tanpa pelanggaran `serious` atau `critical`; tanpa gulir mendatar pada 360 piksel |
| 11.2 server | Setiap TST menjadi uji integrasi terhadap PostgreSQL yang dimigrasi; uji RLS lintas unit; setiap SOD yang ditegakkan trigger diuji dengan percobaan yang harus gagal |
| 11.3 penyatuan | Setiap TST menjadi uji e2e dari layar ke database; kontrak tidak berubah |
| kesiapan | Hasil pengukuran atau artefak operasi yang disebut di issue |

## 3. Nilai yang masih menunggu keputusan

Issue S1 tidak boleh mengunci jawaban OD. Nilai berikut dibaca dari pengaturan dan ditulis `(ditetapkan pemilik; belum ditetapkan)` sampai diputuskan ([lembar keputusan](k05-lembar-keputusan.md)):

- Susunan alur per lembaga (OD-02): data awal alur, bukan kode.
- Pola nomor dan kode klasifikasi (OD-03): pengaturan pencacah.
- Sebutan penerbit SPD (OD-04): `signer_title` pada templat.
- Daftar sumber dana dan tarif (OD-05): tabel yang diisi admin.
- Batas tunggu langkah (OD-07): `max_wait_work_days`, bawaan 2 hari kerja (keputusan pemilik 17 Desember 2026).

## 4. Daftar dan isi

| Issue | Judul | Irisan | Tahap | Ukuran | Bergantung pada |
| --- | --- | --- | --- | --- | --- |
| S1/01 | fitur: kerangka modul ssk, izin, dan uji RLS | A | 11.2 server | M | Gerbang 9 lolos (K/08) |
| S1/02 | fitur: layar data induk unit, pejabat, dan wilayah terhadap mock | B | 11.1 layar | M | S1/01 |
| S1/03 | fitur: server data induk unit, pejabat, dan wilayah | B | 11.2 server | M | S1/02 tidak wajib; kontrak sudah ada |
| S1/04 | fitur: satukan data induk unit, pejabat, dan wilayah | B | 11.3 penyatuan | S | S1/02, S1/03 |
| S1/05 | fitur: layar alur persetujuan dan templat naskah terhadap mock | C | 11.1 layar | M | S1/04 |
| S1/06 | fitur: server alur persetujuan dan templat naskah | C | 11.2 server | M | S1/05 tidak wajib; kontrak sudah ada |
| S1/07 | fitur: satukan alur persetujuan dan templat naskah | C | 11.3 penyatuan | S | S1/05, S1/06 |
| S1/08 | fitur: layar agenda terhadap mock | D | 11.1 layar | M | S1/04 |
| S1/09 | fitur: server agenda | D | 11.2 server | M | S1/08 tidak wajib; kontrak sudah ada |
| S1/10 | fitur: satukan agenda | D | 11.3 penyatuan | S | S1/08, S1/09 |
| S1/11 | fitur: layar draf ST, pelaksana, tujuan, dan biaya terhadap mock | E | 11.1 layar | M | S1/10 |
| S1/12 | fitur: server draf ST, pelaksana, tujuan, dan biaya | E | 11.2 server | M | S1/11 tidak wajib; kontrak sudah ada |
| S1/13 | fitur: satukan draf ST, pelaksana, tujuan, dan biaya | E | 11.3 penyatuan | S | S1/11, S1/12 |
| S1/14 | fitur: layar pengajuan dan keputusan ST terhadap mock | F | 11.1 layar | M | S1/07, S1/13 |
| S1/15 | fitur: server pengajuan ST dan pembentukan putaran | F | 11.2 server | M | S1/07, S1/13 |
| S1/16 | fitur: server keputusan pejabat | F | 11.2 server | M | S1/15 |
| S1/17 | fitur: satukan pengajuan dan keputusan ST | F | 11.3 penyatuan | S | S1/14, S1/16 |
| S1/18 | fitur: layar dokumen, nomor, cetak, dan unggahan terhadap mock | G | 11.1 layar | M | S1/17 |
| S1/19 | fitur: server penerbitan, nomor surat, dan pencabutan | G | 11.2 server | M | S1/16 |
| S1/20 | fitur: unggahan dan penyimpanan PDF bertanda tangan | G | 11.2 server | M | S1/19 |
| S1/21 | fitur: pemindaian berkas unggahan | G | 11.2 server | M | S1/20 |
| S1/22 | fitur: satukan dokumen | G | 11.3 penyatuan | S | S1/18, S1/19, S1/20, S1/21 |
| S1/23 | uji: uji beban dan pemakaian di ponsel | H | kesiapan | M | S1/22 |
| S1/24 | fitur: ekspor keluar menurut rencana keluar | H | kesiapan | M | S1/22 |
| S1/25 | fitur: metrik dan peringatan | H | kesiapan | S | S1/22 |
| S1/26 | dokumen: runbook operasi S1 | H | kesiapan | S | S1/25 |

### `[S1/01] fitur: kerangka modul ssk, izin, dan uji RLS`

- **Tujuan:** Modul `ssk` terdaftar, izin `ssk.*` dibuat dari spesifikasi, dan uji RLS membuktikan unit lain tidak terbaca.
- **REQ:** REQ-033 Akses bercakupan unit; REQ-036 Jejak audit.
- **TST:** TST-033-1, TST-033-2, TST-036-1, TST-036-2.
- **Tabel:** `awcms_ssk_duty_orders`, `awcms_ssk_agendas`, `awcms_ssk_documents`, `awcms_ssk_agenda_events`, `awcms_ssk_approval_decisions`.
- **Izin:** `ssk.duty_orders.read`.
- **Operasi:** `sskDutyOrderGet`, `sskDutyOrderList`, `sskDutyOrderTimeline`.
- **Ancaman:** `THR-001`, `THR-008`.
- **Tidak dikerjakan:** Tabel fitur selain yang dibutuhkan uji RLS; layar.

### `[S1/02] fitur: layar data induk unit, pejabat, dan wilayah terhadap mock`

- **Tujuan:** Layar data induk unit, pejabat, dan wilayah bekerja penuh terhadap mock yang dihasilkan dari kontrak.
- **REQ:** REQ-030 Unit organisasi; REQ-031 Register pejabat bertanggal; REQ-038 Hierarki unit yang sah; REQ-039 Wilayah kerja unit.
- **TST:** TST-030-1, TST-030-2, TST-031-1, TST-031-2, TST-038-1, TST-038-2, TST-039-1, TST-039-2.
- **Layar:** `UI-10`.
- **Tidak dikerjakan:** Server, migrasi, dan penyatuan. Alur persetujuan (irisan C).

### `[S1/03] fitur: server data induk unit, pejabat, dan wilayah`

- **Tujuan:** Unit, hierarki, wilayah kerja, dan register pejabat bertanggal tersimpan dan ditegakkan database.
- **REQ:** REQ-030 Unit organisasi; REQ-031 Register pejabat bertanggal; REQ-038 Hierarki unit yang sah; REQ-039 Wilayah kerja unit.
- **TST:** TST-030-1, TST-030-2, TST-031-1, TST-031-2, TST-038-1, TST-038-2, TST-039-1, TST-039-2.
- **Tabel:** `awcms_ssk_units`, `awcms_ssk_office_holders`, `awcms_ssk_unit_service_areas`.
- **Izin:** `ssk.units.read`, `ssk.units.manage`, `ssk.office_holders.read`, `ssk.office_holders.assign`, `ssk.office_holders.revoke`.
- **Operasi:** `sskUnitList`, `sskUnitCreate`, `sskUnitUpdate`, `sskOfficeHolderList`, `sskOfficeHolderAssign`, `sskOfficeHolderRevoke`, `sskServiceAreasGet`, `sskServiceAreasReplace`.
- **Algoritma:** `ALG-003`, `ALG-007`.
- **Ancaman:** `THR-003`.
- **Tidak dikerjakan:** Layar. Alur persetujuan (irisan C).

### `[S1/04] fitur: satukan data induk unit, pejabat, dan wilayah`

- **Tujuan:** Layar data induk unit, pejabat, dan wilayah memakai server sungguhan dan skenario TST lulus dari ujung ke ujung.
- **REQ:** REQ-030 Unit organisasi; REQ-031 Register pejabat bertanggal; REQ-038 Hierarki unit yang sah; REQ-039 Wilayah kerja unit.
- **TST:** TST-030-1, TST-030-2, TST-031-1, TST-031-2, TST-038-1, TST-038-2, TST-039-1, TST-039-2.
- **Layar:** `UI-10`.
- **Operasi:** `sskUnitList`, `sskUnitCreate`, `sskUnitUpdate`, `sskOfficeHolderList`, `sskOfficeHolderAssign`, `sskOfficeHolderRevoke`, `sskServiceAreasGet`, `sskServiceAreasReplace`.
- **Tidak dikerjakan:** Perubahan kontrak; bila perlu, kembali ke spesifikasi lebih dulu.

### `[S1/05] fitur: layar alur persetujuan dan templat naskah terhadap mock`

- **Tujuan:** Layar alur persetujuan dan templat naskah bekerja penuh terhadap mock yang dihasilkan dari kontrak.
- **REQ:** REQ-029 Mengelola templat naskah; REQ-032 Kebijakan alur berversi.
- **TST:** TST-029-1, TST-029-2, TST-032-1, TST-032-2.
- **Layar:** `UI-12`, `UI-11`.
- **Tidak dikerjakan:** Server, migrasi, dan penyatuan. Menjalankan alur pada ST (irisan F).

### `[S1/06] fitur: server alur persetujuan dan templat naskah`

- **Tujuan:** Kebijakan alur dan templat naskah berversi, dengan penyusun dan penerbit yang berbeda (SOD-05, SOD-06).
- **REQ:** REQ-029 Mengelola templat naskah; REQ-032 Kebijakan alur berversi.
- **TST:** TST-029-1, TST-029-2, TST-032-1, TST-032-2.
- **Tabel:** `awcms_ssk_document_templates`, `awcms_ssk_approval_policies`, `awcms_ssk_approval_policy_steps`.
- **Izin:** `ssk.document_templates.read`, `ssk.document_templates.configure`, `ssk.document_templates.publish`, `ssk.approval_policies.read`, `ssk.approval_policies.configure`, `ssk.approval_policies.publish`.
- **Operasi:** `sskTemplateList`, `sskTemplateCreate`, `sskTemplatePublish`, `sskApprovalPolicyList`, `sskApprovalPolicyCreate`, `sskApprovalPolicyPublish`.
- **Algoritma:** `ALG-003`.
- **Ancaman:** `THR-013`, `THR-007`.
- **Tidak dikerjakan:** Layar. Menjalankan alur pada ST (irisan F).

### `[S1/07] fitur: satukan alur persetujuan dan templat naskah`

- **Tujuan:** Layar alur persetujuan dan templat naskah memakai server sungguhan dan skenario TST lulus dari ujung ke ujung.
- **REQ:** REQ-029 Mengelola templat naskah; REQ-032 Kebijakan alur berversi.
- **TST:** TST-029-1, TST-029-2, TST-032-1, TST-032-2.
- **Layar:** `UI-12`, `UI-11`.
- **Operasi:** `sskTemplateList`, `sskTemplateCreate`, `sskTemplatePublish`, `sskApprovalPolicyList`, `sskApprovalPolicyCreate`, `sskApprovalPolicyPublish`.
- **Tidak dikerjakan:** Perubahan kontrak; bila perlu, kembali ke spesifikasi lebih dulu.

### `[S1/08] fitur: layar agenda terhadap mock`

- **Tujuan:** Layar agenda bekerja penuh terhadap mock yang dihasilkan dari kontrak.
- **REQ:** REQ-001 Membuat agenda; REQ-002 Konfirmasi agenda oleh atasan; REQ-003 Mencari agenda; REQ-004 Membatalkan agenda.
- **TST:** TST-001-1, TST-001-2, TST-002-1, TST-002-2, TST-003-1, TST-003-2, TST-004-1, TST-004-2.
- **Layar:** `UI-02`, `UI-03`.
- **Tidak dikerjakan:** Server, migrasi, dan penyatuan. ST dari agenda (irisan E).

### `[S1/09] fitur: server agenda`

- **Tujuan:** Agenda dibuat, dikonfirmasi pejabat unit, dicari, dan dibatalkan dengan larangan SOD-07.
- **REQ:** REQ-001 Membuat agenda; REQ-002 Konfirmasi agenda oleh atasan; REQ-003 Mencari agenda; REQ-004 Membatalkan agenda.
- **TST:** TST-001-1, TST-001-2, TST-002-1, TST-002-2, TST-003-1, TST-003-2, TST-004-1, TST-004-2.
- **Tabel:** `awcms_ssk_agendas`, `awcms_ssk_agenda_events`, `awcms_ssk_office_holders`, `awcms_ssk_duty_orders`.
- **Izin:** `ssk.agendas.create`, `ssk.agendas.update`, `ssk.agendas.approve`, `ssk.agendas.read`, `ssk.agendas.cancel`.
- **Operasi:** `sskAgendaCreate`, `sskAgendaUpdate`, `sskAgendaPropose`, `sskAgendaConfirm`, `sskAgendaReturn`, `sskAgendaList`, `sskAgendaGet`, `sskAgendaCancel`.
- **Algoritma:** `ALG-001`.
- **Ancaman:** `THR-004`, `THR-001`.
- **Tidak dikerjakan:** Layar. ST dari agenda (irisan E).

### `[S1/10] fitur: satukan agenda`

- **Tujuan:** Layar agenda memakai server sungguhan dan skenario TST lulus dari ujung ke ujung.
- **REQ:** REQ-001 Membuat agenda; REQ-002 Konfirmasi agenda oleh atasan; REQ-003 Mencari agenda; REQ-004 Membatalkan agenda.
- **TST:** TST-001-1, TST-001-2, TST-002-1, TST-002-2, TST-003-1, TST-003-2, TST-004-1, TST-004-2.
- **Layar:** `UI-02`, `UI-03`.
- **Operasi:** `sskAgendaCreate`, `sskAgendaUpdate`, `sskAgendaPropose`, `sskAgendaConfirm`, `sskAgendaReturn`, `sskAgendaList`, `sskAgendaGet`, `sskAgendaCancel`.
- **Tidak dikerjakan:** Perubahan kontrak; bila perlu, kembali ke spesifikasi lebih dulu.

### `[S1/11] fitur: layar draf ST, pelaksana, tujuan, dan biaya terhadap mock`

- **Tujuan:** Layar draf ST, pelaksana, tujuan, dan biaya bekerja penuh terhadap mock yang dihasilkan dari kontrak.
- **REQ:** REQ-005 Membuat ST dari agenda; REQ-006 Membuat ST tanpa agenda; REQ-007 Pelaksana dari data pegawai; REQ-008 Tujuan dan tanggal; REQ-009 Rincian biaya dihitung server; REQ-010 Mencegah penugasan bentrok; REQ-034 Biaya hanya bagi yang berkepentingan; REQ-035 NIP tersamar; REQ-051 Isian SPD.
- **TST:** TST-005-1, TST-005-2, TST-006-1, TST-006-2, TST-007-1, TST-007-2, TST-008-1, TST-008-2, TST-009-1, TST-009-2, TST-010-1, TST-010-2, TST-034-1, TST-034-2, TST-035-1, TST-035-2, TST-051-1, TST-051-2.
- **Layar:** `UI-03`, `UI-05`, `UI-07`, `UI-06`, `UI-09`.
- **Tidak dikerjakan:** Server, migrasi, dan penyatuan. Pengajuan dan persetujuan (irisan F). Pemeriksaan tarif terhadap Perbup 12/2025 menunggu OD-05.

### `[S1/12] fitur: server draf ST, pelaksana, tujuan, dan biaya`

- **Tujuan:** Draf ST dengan pelaksana, tujuan, isian SPD, dan biaya yang dihitung server, termasuk penolakan bentrok.
- **REQ:** REQ-005 Membuat ST dari agenda; REQ-006 Membuat ST tanpa agenda; REQ-007 Pelaksana dari data pegawai; REQ-008 Tujuan dan tanggal; REQ-009 Rincian biaya dihitung server; REQ-010 Mencegah penugasan bentrok; REQ-034 Biaya hanya bagi yang berkepentingan; REQ-035 NIP tersamar; REQ-051 Isian SPD.
- **TST:** TST-005-1, TST-005-2, TST-006-1, TST-006-2, TST-007-1, TST-007-2, TST-008-1, TST-008-2, TST-009-1, TST-009-2, TST-010-1, TST-010-2, TST-034-1, TST-034-2, TST-035-1, TST-035-2, TST-051-1, TST-051-2.
- **Tabel:** `awcms_ssk_duty_orders`, `awcms_ssk_agendas`, `awcms_ssk_duty_order_members`, `awcms_ssk_staff_positions`, `awcms_ssk_duty_order_rounds`, `awcms_ssk_duty_order_destinations`, `awcms_ssk_duty_order_cost_lines`, `awcms_ssk_documents`.
- **Izin:** `ssk.duty_orders.create`, `ssk.duty_orders.update`, `ssk.units.read`, `ssk.duty_costs.read`, `ssk.duty_costs.update`, `ssk.duty_orders.read`, `ssk.duty_submissions.create`, `ssk.documents.read`.
- **Operasi:** `sskDutyOrderCreate`, `sskDutyOrderUpdate`, `sskStaffSearch`, `sskDutyCostsGet`, `sskDutyCostsReplace`, `sskDutyConflictCheck`, `sskDutyOrderSubmit`, `sskDocumentPrint`.
- **Algoritma:** `ALG-002`, `ALG-005`, `ALG-006`, `ALG-009`.
- **Ancaman:** `THR-002`, `THR-006`.
- **Tidak dikerjakan:** Layar. Pengajuan dan persetujuan (irisan F). Pemeriksaan tarif terhadap Perbup 12/2025 menunggu OD-05.

### `[S1/13] fitur: satukan draf ST, pelaksana, tujuan, dan biaya`

- **Tujuan:** Layar draf ST, pelaksana, tujuan, dan biaya memakai server sungguhan dan skenario TST lulus dari ujung ke ujung.
- **REQ:** REQ-005 Membuat ST dari agenda; REQ-006 Membuat ST tanpa agenda; REQ-007 Pelaksana dari data pegawai; REQ-008 Tujuan dan tanggal; REQ-009 Rincian biaya dihitung server; REQ-010 Mencegah penugasan bentrok; REQ-034 Biaya hanya bagi yang berkepentingan; REQ-035 NIP tersamar; REQ-051 Isian SPD.
- **TST:** TST-005-1, TST-005-2, TST-006-1, TST-006-2, TST-007-1, TST-007-2, TST-008-1, TST-008-2, TST-009-1, TST-009-2, TST-010-1, TST-010-2, TST-034-1, TST-034-2, TST-035-1, TST-035-2, TST-051-1, TST-051-2.
- **Layar:** `UI-03`, `UI-05`, `UI-07`, `UI-06`, `UI-09`.
- **Operasi:** `sskDutyOrderCreate`, `sskDutyOrderUpdate`, `sskStaffSearch`, `sskDutyCostsGet`, `sskDutyCostsReplace`, `sskDutyConflictCheck`, `sskDutyOrderSubmit`, `sskDocumentPrint`.
- **Tidak dikerjakan:** Perubahan kontrak; bila perlu, kembali ke spesifikasi lebih dulu.

### `[S1/14] fitur: layar pengajuan dan keputusan ST terhadap mock`

- **Tujuan:** Pengajuan, antrean, garis waktu, dan keputusan ST bekerja penuh terhadap mock.
- **REQ:** REQ-011 Pengajuan mengunci isi; REQ-012 Membatalkan ST; REQ-013 Garis waktu ST; REQ-014 Alur persetujuan menurut kebijakan; REQ-015 Langkah keuangan bersyarat; REQ-040 ST dari unit di bawah lembaga; REQ-016 Persetujuan akhir tidak dapat dilewati; REQ-017 Hanya pejabat yang sedang menjabat; REQ-018 Pemisahan tugas; REQ-019 Setujui, kembalikan, atau tolak; REQ-020 Putaran baru setelah dikembalikan; REQ-021 Antrean persetujuan; REQ-022 Penanda tugas dalam aplikasi.
- **TST:** TST-011-1, TST-011-2, TST-012-1, TST-012-2, TST-013-1, TST-013-2, TST-014-1, TST-014-2, TST-015-1, TST-015-2, TST-040-1, TST-040-2, TST-040-3, TST-016-1, TST-016-2, TST-017-1, TST-017-2, TST-018-1, TST-018-2, TST-019-1, TST-019-2, TST-020-1, TST-020-2, TST-021-1, TST-021-2, TST-022-1, TST-022-2.
- **Layar:** `UI-05`, `UI-06`, `UI-04`, `UI-11`, `UI-07`, `UI-10`, `UI-01`.
- **Tidak dikerjakan:** Server dan penyatuan.

### `[S1/15] fitur: server pengajuan ST dan pembentukan putaran`

- **Tujuan:** Pengajuan mengunci isi dan membentuk putaran dari kebijakan alur yang berlaku (ALG-003).
- **REQ:** REQ-011 Pengajuan mengunci isi; REQ-012 Membatalkan ST; REQ-013 Garis waktu ST; REQ-014 Alur persetujuan menurut kebijakan; REQ-015 Langkah keuangan bersyarat; REQ-040 ST dari unit di bawah lembaga.
- **TST:** TST-011-1, TST-011-2, TST-012-1, TST-012-2, TST-013-1, TST-013-2, TST-014-1, TST-014-2, TST-015-1, TST-015-2, TST-040-1, TST-040-2, TST-040-3.
- **Tabel:** `awcms_ssk_duty_order_rounds`, `awcms_ssk_duty_orders`, `awcms_ssk_approval_decisions`, `awcms_ssk_approval_policies`, `awcms_ssk_approval_policy_steps`, `awcms_ssk_approval_steps`.
- **Izin:** `ssk.duty_submissions.create`, `ssk.duty_orders.cancel`, `ssk.duty_orders.read`, `ssk.approval_policies.read`.
- **Operasi:** `sskDutyOrderSubmit`, `sskDutyOrderCancel`, `sskDutyOrderList`, `sskDutyOrderGet`, `sskDutyOrderTimeline`, `sskApprovalPreview`.
- **Algoritma:** `ALG-002`, `ALG-003`.
- **Ancaman:** `THR-005`, `THR-001`, `THR-007`.
- **Tidak dikerjakan:** Keputusan pejabat (S1/16).

### `[S1/16] fitur: server keputusan pejabat`

- **Tujuan:** Pejabat yang sedang menjabat menyetujui, mengembalikan, atau menolak, dengan SOD-01 sampai SOD-03 ditegakkan trigger.
- **REQ:** REQ-016 Persetujuan akhir tidak dapat dilewati; REQ-017 Hanya pejabat yang sedang menjabat; REQ-018 Pemisahan tugas; REQ-019 Setujui, kembalikan, atau tolak; REQ-020 Putaran baru setelah dikembalikan; REQ-021 Antrean persetujuan; REQ-022 Penanda tugas dalam aplikasi.
- **TST:** TST-016-1, TST-016-2, TST-017-1, TST-017-2, TST-018-1, TST-018-2, TST-019-1, TST-019-2, TST-020-1, TST-020-2, TST-021-1, TST-021-2, TST-022-1, TST-022-2.
- **Tabel:** `awcms_ssk_approval_policy_steps`, `awcms_ssk_approval_steps`, `awcms_ssk_office_holders`, `awcms_ssk_approval_decisions`, `awcms_ssk_duty_order_members`, `awcms_ssk_duty_orders`, `awcms_ssk_duty_order_rounds`.
- **Izin:** `ssk.approval_policies.publish`, `ssk.duty_decisions.approve`, `ssk.duty_orders.read`, `ssk.duty_decisions.reject`, `ssk.duty_submissions.create`.
- **Operasi:** `sskApprovalPolicyPublish`, `sskApprovalDecide`, `sskApprovalPreview`, `sskDutyOrderSubmit`, `sskDutyOrderTimeline`, `sskApprovalTaskList`.
- **Algoritma:** `ALG-003`, `ALG-002`.
- **Ancaman:** `THR-007`, `THR-003`, `THR-004`, `THR-008`, `THR-005`, `THR-001`, `THR-009`.
- **Tidak dikerjakan:** Penerbitan dokumen (irisan G).

### `[S1/17] fitur: satukan pengajuan dan keputusan ST`

- **Tujuan:** Pengajuan sampai keputusan akhir berjalan dari ujung ke ujung dengan server sungguhan.
- **REQ:** REQ-011 Pengajuan mengunci isi; REQ-012 Membatalkan ST; REQ-013 Garis waktu ST; REQ-014 Alur persetujuan menurut kebijakan; REQ-015 Langkah keuangan bersyarat; REQ-040 ST dari unit di bawah lembaga; REQ-016 Persetujuan akhir tidak dapat dilewati; REQ-017 Hanya pejabat yang sedang menjabat; REQ-018 Pemisahan tugas; REQ-019 Setujui, kembalikan, atau tolak; REQ-020 Putaran baru setelah dikembalikan; REQ-021 Antrean persetujuan; REQ-022 Penanda tugas dalam aplikasi.
- **TST:** TST-011-1, TST-011-2, TST-012-1, TST-012-2, TST-013-1, TST-013-2, TST-014-1, TST-014-2, TST-015-1, TST-015-2, TST-040-1, TST-040-2, TST-040-3, TST-016-1, TST-016-2, TST-017-1, TST-017-2, TST-018-1, TST-018-2, TST-019-1, TST-019-2, TST-020-1, TST-020-2, TST-021-1, TST-021-2, TST-022-1, TST-022-2.
- **Layar:** `UI-05`, `UI-06`, `UI-04`, `UI-11`, `UI-07`, `UI-10`, `UI-01`.
- **Operasi:** `sskDutyOrderSubmit`, `sskDutyOrderCancel`, `sskDutyOrderList`, `sskDutyOrderGet`, `sskDutyOrderTimeline`, `sskApprovalPreview`, `sskApprovalPolicyPublish`, `sskApprovalDecide`, `sskApprovalTaskList`.
- **Tidak dikerjakan:** Perubahan kontrak.

### `[S1/18] fitur: layar dokumen, nomor, cetak, dan unggahan terhadap mock`

- **Tujuan:** Operator menerbitkan, mencetak, mengunggah, dan mencabut dokumen terhadap mock.
- **REQ:** REQ-023 Nomor surat saat terbit; REQ-024 Nomor tidak dipakai ulang; REQ-025 Dokumen tidak berubah setelah terbit; REQ-026 Mencetak ST dan SPD; REQ-028 Mencabut dokumen terbit; REQ-049 Bentuk cetak menurut tata naskah daerah; REQ-050 Penanda tangan SPD terpisah; REQ-027 Mengunggah dokumen bertanda tangan.
- **TST:** TST-023-1, TST-023-2, TST-024-1, TST-024-2, TST-025-1, TST-025-2, TST-026-1, TST-026-2, TST-028-1, TST-028-2, TST-049-1, TST-049-2, TST-050-1, TST-050-2, TST-027-1, TST-027-2.
- **Layar:** `UI-08`, `UI-09`, `UI-12`, `UI-10`.
- **Tidak dikerjakan:** Server dan penyatuan.

### `[S1/19] fitur: server penerbitan, nomor surat, dan pencabutan`

- **Tujuan:** Penerbitan memberi nomor dalam satu transaksi tanpa nomor hilang atau ganda (ALG-004) dan membekukan cuplikan dokumen.
- **REQ:** REQ-023 Nomor surat saat terbit; REQ-024 Nomor tidak dipakai ulang; REQ-025 Dokumen tidak berubah setelah terbit; REQ-026 Mencetak ST dan SPD; REQ-028 Mencabut dokumen terbit; REQ-049 Bentuk cetak menurut tata naskah daerah; REQ-050 Penanda tangan SPD terpisah.
- **TST:** TST-023-1, TST-023-2, TST-024-1, TST-024-2, TST-025-1, TST-025-2, TST-026-1, TST-026-2, TST-028-1, TST-028-2, TST-049-1, TST-049-2, TST-050-1, TST-050-2.
- **Tabel:** `awcms_ssk_number_sequences`, `awcms_ssk_document_numbers`, `awcms_ssk_documents`, `awcms_ssk_document_templates`, `awcms_ssk_duty_orders`, `awcms_ssk_units`, `awcms_ssk_office_holders`.
- **Izin:** `ssk.documents.publish`, `ssk.documents.read`, `ssk.documents.revoke`, `ssk.document_templates.read`, `ssk.office_holders.read`.
- **Operasi:** `sskDocumentIssue`, `sskDocumentRevoke`, `sskNumberLedger`, `sskDocumentGet`, `sskDocumentPrint`, `sskDocumentList`, `sskTemplateList`, `sskOfficeHolderList`.
- **Algoritma:** `ALG-004`, `ALG-002`, `ALG-009`.
- **Ancaman:** `THR-010`, `THR-005`, `THR-002`, `THR-008`, `THR-003`.
- **Tidak dikerjakan:** Unggahan berkas (S1/20). Pola nomor resmi dan kode klasifikasi menunggu OD-03 dan dibaca dari pengaturan.

### `[S1/20] fitur: unggahan dan penyimpanan PDF bertanda tangan`

- **Tujuan:** Pindaian PDF tersimpan di penyimpanan objek privat dengan batas ukuran NFR-07 dan unduhan teraudit.
- **REQ:** REQ-027 Mengunggah dokumen bertanda tangan.
- **TST:** TST-027-1, TST-027-2.
- **Tabel:** `awcms_ssk_document_files`, `awcms_ssk_documents`.
- **Izin:** `ssk.documents.update`, `ssk.documents.read`.
- **Operasi:** `sskSignedFileUpload`, `sskSignedFileDownload`.
- **Algoritma:** `ALG-002`.
- **Ancaman:** `THR-011`, `THR-012`.
- **Catatan:** Menutup celah `media_library` hanya menerima gambar ([system-design.md](../system-design.md) §10).
- **Tidak dikerjakan:** Pemindaian isi berkas (S1/21).

### `[S1/21] fitur: pemindaian berkas unggahan`

- **Tujuan:** Berkas unggahan dipindai sebelum dapat diunduh; berkas yang belum atau gagal dipindai tidak pernah disajikan.
- **REQ:** REQ-027 Mengunggah dokumen bertanda tangan.
- **TST:** TST-027-1, TST-027-2.
- **Tabel:** `awcms_ssk_document_files`, `awcms_ssk_documents`.
- **Izin:** `ssk.documents.update`, `ssk.documents.read`.
- **Operasi:** `sskSignedFileUpload`, `sskSignedFileDownload`.
- **Algoritma:** `ALG-002`.
- **Ancaman:** `THR-011`, `THR-012`.
- **Catatan:** Menutup celah tidak ada pemindai berkas (THR-011, [system-design.md](../system-design.md) §10).
- **Tidak dikerjakan:** Pilihan produk pemindai di luar ADR-SSK-0008.

### `[S1/22] fitur: satukan dokumen`

- **Tujuan:** Alur S1 lengkap dari agenda sampai dokumen terbit berjalan dari ujung ke ujung.
- **REQ:** REQ-023 Nomor surat saat terbit; REQ-024 Nomor tidak dipakai ulang; REQ-025 Dokumen tidak berubah setelah terbit; REQ-026 Mencetak ST dan SPD; REQ-028 Mencabut dokumen terbit; REQ-049 Bentuk cetak menurut tata naskah daerah; REQ-050 Penanda tangan SPD terpisah; REQ-027 Mengunggah dokumen bertanda tangan.
- **TST:** TST-023-1, TST-023-2, TST-024-1, TST-024-2, TST-025-1, TST-025-2, TST-026-1, TST-026-2, TST-028-1, TST-028-2, TST-049-1, TST-049-2, TST-050-1, TST-050-2, TST-027-1, TST-027-2.
- **Layar:** `UI-08`, `UI-09`, `UI-12`, `UI-10`.
- **Operasi:** `sskDocumentIssue`, `sskDocumentRevoke`, `sskNumberLedger`, `sskDocumentGet`, `sskDocumentPrint`, `sskDocumentList`, `sskTemplateList`, `sskOfficeHolderList`, `sskSignedFileUpload`, `sskSignedFileDownload`.
- **Tidak dikerjakan:** Perubahan kontrak.

### `[S1/23] uji: uji beban dan pemakaian di ponsel`

- **Tujuan:** NFR-01 diukur pada beban yang disepakati, dan REQ-037 diperiksa pada ponsel nyata.
- **REQ:** REQ-037 Dapat dipakai di ponsel.
- **TST:** TST-037-1, TST-037-2.
- **Layar:** `UI-01`, `UI-07`.
- **Catatan:** Hasilnya pengukuran, bukan klaim. Bila angka sasaran belum diputuskan, laporan memuat angka terukur saja.
- **Tidak dikerjakan:** Penetapan angka sasaran; angka di blueprint §6 masih usulan (OD-12).

### `[S1/24] fitur: ekspor keluar menurut rencana keluar`

- **Tujuan:** Perintah ekspor menghasilkan CSV per tabel, JSON per cuplikan, dan PDF asli dengan daftar SHA-256, lalu diuji ke lingkungan kosong (EXIT-001).
- **Tidak dikerjakan:** Impor ke sistem lain.

### `[S1/25] fitur: metrik dan peringatan`

- **Tujuan:** Metrik di [system-design.md](../system-design.md) §9 untuk slice S1 tersedia tanpa nama, NIP, atau ID pegawai.
- **Tidak dikerjakan:** Metrik E2. Batas tunggu langkah menunggu OD-07.

### `[S1/26] dokumen: runbook operasi S1`

- **Tujuan:** Runbook untuk pemulihan, nomor manual darurat, pencabutan, dan tanggapan peringatan dari S1/25.
- **Tidak dikerjakan:** Gerbang 15 dan rilis.

## Changelog

### 2026-12-17 - v0.1.1

- Batas tunggu langkah menjadi `max_wait_work_days`, bawaan 2 hari kerja (OD-07).

### 2026-12-15 - v0.1.0

- Versi awal.
