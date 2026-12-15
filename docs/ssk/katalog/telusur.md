# Telusur kebutuhan

> Dihasilkan dari seluruh `docs/ssk/spec/` dan `docs/ssk/kontrak/` oleh `bun run ssk:spec`. Jangan disunting tangan.

Satu baris per kebutuhan. Izin per operasi ada di [api.md](api.md).

| REQ | Layar | Ancaman | Aturan | Tes | Operasi |
| --- | --- | --- | --- | --- | --- |
| REQ-001 | UI-02, UI-03 | tidak ada | ALG-001 | TST-001-1, TST-001-2 | `sskAgendaCreate`, `sskAgendaUpdate` |
| REQ-002 | UI-03 | THR-004 | ALG-001 | TST-002-1, TST-002-2 | `sskAgendaPropose`, `sskAgendaConfirm`, `sskAgendaReturn` |
| REQ-003 | UI-02 | THR-001 | tidak ada | TST-003-1, TST-003-2 | `sskAgendaList`, `sskAgendaGet` |
| REQ-004 | UI-03 | tidak ada | ALG-001 | TST-004-1, TST-004-2 | `sskAgendaCancel` |
| REQ-005 | UI-03, UI-05 | tidak ada | ALG-002 | TST-005-1, TST-005-2 | `sskDutyOrderCreate` |
| REQ-006 | UI-05 | tidak ada | ALG-002 | TST-006-1, TST-006-2 | `sskDutyOrderCreate`, `sskDutyOrderUpdate` |
| REQ-007 | UI-05 | THR-002 | ALG-002 | TST-007-1, TST-007-2 | `sskDutyOrderUpdate`, `sskStaffSearch` |
| REQ-008 | UI-05 | tidak ada | ALG-005 | TST-008-1, TST-008-2 | `sskDutyOrderUpdate` |
| REQ-009 | UI-05 | THR-006 | ALG-006 | TST-009-1, TST-009-2 | `sskDutyCostsGet`, `sskDutyCostsReplace` |
| REQ-010 | UI-05, UI-07 | THR-006 | ALG-005 | TST-010-1, TST-010-2 | `sskDutyConflictCheck`, `sskDutyOrderSubmit` |
| REQ-011 | UI-05, UI-06 | THR-005 | ALG-002 | TST-011-1, TST-011-2 | `sskDutyOrderSubmit` |
| REQ-012 | UI-06 | tidak ada | ALG-002 | TST-012-1, TST-012-2 | `sskDutyOrderCancel` |
| REQ-013 | UI-04, UI-06 | THR-001 | tidak ada | TST-013-1, TST-013-2 | `sskDutyOrderList`, `sskDutyOrderGet`, `sskDutyOrderTimeline` |
| REQ-014 | UI-05, UI-11 | THR-007 | ALG-003 | TST-014-1, TST-014-2 | `sskApprovalPreview`, `sskDutyOrderSubmit` |
| REQ-015 | UI-06, UI-07 | THR-007 | ALG-003 | TST-015-1, TST-015-2 | `sskDutyOrderSubmit`, `sskApprovalPreview` |
| REQ-016 | UI-07, UI-11 | THR-007 | ALG-003 | TST-016-1, TST-016-2 | `sskApprovalPolicyPublish`, `sskApprovalDecide` |
| REQ-017 | UI-07, UI-10 | THR-003 | ALG-003 | TST-017-1, TST-017-2 | `sskApprovalDecide` |
| REQ-018 | UI-05, UI-07 | THR-004 | ALG-003 | TST-018-1, TST-018-2 | `sskApprovalDecide`, `sskApprovalPreview` |
| REQ-019 | UI-07 | THR-008 | ALG-002, ALG-003 | TST-019-1, TST-019-2 | `sskApprovalDecide` |
| REQ-020 | UI-06, UI-07 | THR-005 | ALG-002, ALG-003 | TST-020-1, TST-020-2 | `sskDutyOrderSubmit`, `sskDutyOrderTimeline` |
| REQ-021 | UI-01, UI-07 | THR-001 | tidak ada | TST-021-1, TST-021-2 | `sskApprovalTaskList` |
| REQ-022 | UI-01 | THR-009 | tidak ada | TST-022-1, TST-022-2 | `sskApprovalTaskList` |
| REQ-023 | UI-08 | THR-010 | ALG-004 | TST-023-1, TST-023-2 | `sskDocumentIssue` |
| REQ-024 | UI-08 | THR-010 | ALG-004 | TST-024-1, TST-024-2 | `sskDocumentRevoke`, `sskNumberLedger` |
| REQ-025 | UI-08, UI-09 | THR-005 | ALG-002 | TST-025-1, TST-025-2 | `sskDocumentIssue`, `sskDocumentGet` |
| REQ-026 | UI-08, UI-09 | THR-002 | tidak ada | TST-026-1, TST-026-2 | `sskDocumentPrint`, `sskDocumentList` |
| REQ-027 | UI-08 | THR-011, THR-012 | ALG-002 | TST-027-1, TST-027-2 | `sskSignedFileUpload`, `sskSignedFileDownload` |
| REQ-028 | UI-08 | THR-008 | ALG-002, ALG-004 | TST-028-1, TST-028-2 | `sskDocumentRevoke` |
| REQ-029 | UI-12 | THR-013 | tidak ada | TST-029-1, TST-029-2 | `sskTemplateList`, `sskTemplateCreate`, `sskTemplatePublish` |
| REQ-030 | UI-10 | tidak ada | tidak ada | TST-030-1, TST-030-2 | `sskUnitList`, `sskUnitCreate`, `sskUnitUpdate` |
| REQ-031 | UI-10 | THR-003 | ALG-003 | TST-031-1, TST-031-2 | `sskOfficeHolderList`, `sskOfficeHolderAssign`, `sskOfficeHolderRevoke` |
| REQ-032 | UI-11 | THR-007 | ALG-003 | TST-032-1, TST-032-2 | `sskApprovalPolicyList`, `sskApprovalPolicyCreate`, `sskApprovalPolicyPublish` |
| REQ-033 | UI-04 | THR-001 | tidak ada | TST-033-1, TST-033-2 | `sskDutyOrderGet`, `sskDutyOrderList` |
| REQ-034 | UI-06, UI-07 | THR-002 | tidak ada | TST-034-1, TST-034-2 | `sskDutyCostsGet` |
| REQ-035 | UI-05, UI-09 | THR-002 | tidak ada | TST-035-1, TST-035-2 | `sskStaffSearch`, `sskDocumentPrint` |
| REQ-036 | UI-06 | THR-008 | tidak ada | TST-036-1, TST-036-2 | `sskDutyOrderTimeline` |
| REQ-037 | UI-01, UI-07 | tidak ada | tidak ada | TST-037-1, TST-037-2 | `sskApprovalTaskList`, `sskApprovalDecide` |

## Layar ke kebutuhan

| Layar | Nama | Templat | Menu | Kebutuhan |
| --- | --- | --- | --- | --- |
| UI-01 | Beranda | T6 | Ringkasan | REQ-021, REQ-022, REQ-037 |
| UI-02 | Daftar dan kalender agenda | T1 | Agenda | REQ-001, REQ-003 |
| UI-03 | Detail agenda | T3 | Agenda | REQ-001, REQ-002, REQ-004, REQ-005 |
| UI-04 | Daftar Surat Tugas | T1 | Surat Tugas | REQ-013, REQ-033 |
| UI-05 | Wizard Surat Tugas | T4 | Surat Tugas | REQ-005, REQ-006, REQ-007, REQ-008, REQ-009, REQ-010, REQ-011, REQ-014, REQ-018, REQ-035 |
| UI-06 | Detail Surat Tugas dan garis waktu | T3 | Surat Tugas | REQ-011, REQ-012, REQ-013, REQ-015, REQ-020, REQ-034, REQ-036 |
| UI-07 | Antrean dan tinjauan persetujuan | T5 | Persetujuan | REQ-010, REQ-015, REQ-016, REQ-017, REQ-018, REQ-019, REQ-020, REQ-021, REQ-034, REQ-037 |
| UI-08 | Penerbitan dokumen | T5 | Dokumen | REQ-023, REQ-024, REQ-025, REQ-026, REQ-027, REQ-028 |
| UI-09 | Pratinjau cetak | cetak | Dokumen | REQ-025, REQ-026, REQ-035 |
| UI-10 | Unit dan pejabat | T5 | Data induk | REQ-017, REQ-030, REQ-031 |
| UI-11 | Alur persetujuan | T5 | Data induk | REQ-014, REQ-016, REQ-032 |
| UI-12 | Templat naskah | T5 | Data induk | REQ-029 |
