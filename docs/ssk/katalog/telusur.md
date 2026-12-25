# Telusur kebutuhan

> Dihasilkan dari seluruh `docs/ssk/spec/` dan `docs/ssk/kontrak/` oleh `bun run ssk:spec`. Jangan disunting tangan.

Satu baris per kebutuhan. Izin per operasi ada di [api.md](api.md).

| REQ | Layar | Ancaman | Aturan | Tes | Operasi |
| --- | --- | --- | --- | --- | --- |
| REQ-001 | UI-02, UI-03 | tidak ada | ALG-001 | TST-001-1, TST-001-2, TST-001-3, TST-001-4, TST-001-5 | `sskAgendaCreate`, `sskAgendaUpdate`, `sskUnitList` |
| REQ-002 | UI-02, UI-03 | THR-004 | ALG-001 | TST-002-1, TST-002-2, TST-002-3, TST-002-4, TST-002-5, TST-002-6 | `sskAgendaList`, `sskAgendaGet`, `sskAgendaPropose`, `sskAgendaConfirm`, `sskAgendaReturn` |
| REQ-003 | UI-02 | THR-001 | ALG-007 | TST-003-1, TST-003-2, TST-003-3, TST-003-4 | `sskAgendaList`, `sskAgendaGet` |
| REQ-004 | UI-03 | tidak ada | ALG-001 | TST-004-1, TST-004-2, TST-004-3, TST-004-4 | `sskAgendaGet`, `sskAgendaCancel` |
| REQ-005 | UI-03, UI-05, UI-06, UI-07 | tidak ada | ALG-002 | TST-005-1, TST-005-2, TST-005-3, TST-005-4, TST-005-5, TST-005-6 | `sskAgendaGet`, `sskDutyOrderCreate`, `sskDutyOrderGet` |
| REQ-006 | UI-05 | tidak ada | ALG-002 | TST-006-1, TST-006-2, TST-006-3, TST-006-4 | `sskDutyOrderCreate`, `sskDutyOrderUpdate`, `sskUnitList` |
| REQ-007 | UI-05 | THR-002 | ALG-002, ALG-007 | TST-007-1, TST-007-2, TST-007-3, TST-007-4 | `sskDutyOrderUpdate`, `sskStaffSearch` |
| REQ-008 | UI-05 | tidak ada | ALG-005 | TST-008-1, TST-008-2 | `sskDutyOrderUpdate` |
| REQ-009 | UI-05 | THR-006 | ALG-006 | TST-009-1, TST-009-2 | `sskDutyCostsGet`, `sskDutyCostsReplace` |
| REQ-010 | UI-05, UI-07 | THR-006 | ALG-005 | TST-010-1, TST-010-2 | `sskDutyConflictCheck`, `sskDutyOrderSubmit` |
| REQ-011 | UI-05, UI-06 | THR-005 | ALG-002 | TST-011-1, TST-011-2, TST-011-3 | `sskDutyOrderSubmit` |
| REQ-012 | UI-06 | tidak ada | ALG-002 | TST-012-1, TST-012-2 | `sskDutyOrderCancel` |
| REQ-013 | UI-04, UI-05, UI-06 | THR-001 | tidak ada | TST-013-1, TST-013-2, TST-013-3, TST-013-4, TST-013-5 | `sskDutyOrderList`, `sskDutyOrderGet`, `sskDutyOrderTimeline` |
| REQ-014 | UI-05, UI-11 | THR-007 | ALG-003 | TST-014-1, TST-014-2 | `sskApprovalPreview`, `sskDutyOrderSubmit` |
| REQ-015 | UI-06, UI-07 | THR-007 | ALG-003 | TST-015-1, TST-015-2 | `sskDutyOrderSubmit`, `sskApprovalPreview` |
| REQ-016 | UI-07, UI-11 | THR-007 | ALG-003 | TST-016-1, TST-016-2 | `sskApprovalPolicyPublish`, `sskApprovalDecide` |
| REQ-017 | UI-07, UI-10 | THR-003 | ALG-003 | TST-017-1, TST-017-2 | `sskApprovalDecide` |
| REQ-018 | UI-05, UI-07 | THR-004 | ALG-003 | TST-018-1, TST-018-2 | `sskApprovalDecide`, `sskApprovalPreview` |
| REQ-019 | UI-07 | THR-008 | ALG-002, ALG-003 | TST-019-1, TST-019-2 | `sskApprovalDecide` |
| REQ-020 | UI-06, UI-07 | THR-005 | ALG-002, ALG-003 | TST-020-1, TST-020-2 | `sskDutyOrderSubmit`, `sskDutyOrderTimeline` |
| REQ-021 | UI-01, UI-07 | THR-001 | tidak ada | TST-021-1, TST-021-2, TST-021-3, TST-021-4 | `sskApprovalTaskList` |
| REQ-022 | UI-01 | THR-009 | tidak ada | TST-022-1, TST-022-2 | `sskApprovalTaskList` |
| REQ-023 | UI-08 | THR-010 | ALG-004 | TST-023-1, TST-023-2 | `sskDocumentIssue` |
| REQ-024 | UI-08 | THR-010 | ALG-004 | TST-024-1, TST-024-2 | `sskDocumentRevoke`, `sskNumberLedger` |
| REQ-025 | UI-08, UI-09 | THR-005 | ALG-002 | TST-025-1, TST-025-2 | `sskDocumentIssue`, `sskDocumentGet` |
| REQ-026 | UI-08, UI-09 | THR-002 | tidak ada | TST-026-1, TST-026-2, TST-026-3 | `sskDocumentPrint`, `sskDocumentList` |
| REQ-027 | UI-08 | THR-011, THR-012 | ALG-002 | TST-027-1, TST-027-2, TST-027-3, TST-027-4, TST-027-5, TST-027-6 | `sskSignedFileUpload`, `sskSignedFileDownload` |
| REQ-028 | UI-08 | THR-008 | ALG-002, ALG-004 | TST-028-1, TST-028-2 | `sskDocumentRevoke` |
| REQ-029 | UI-12 | THR-013 | tidak ada | TST-029-1, TST-029-2, TST-029-3 | `sskTemplateList`, `sskTemplateCreate`, `sskTemplatePublish` |
| REQ-049 | UI-09, UI-12 | tidak ada | ALG-009 | TST-049-1, TST-049-2, TST-049-3, TST-049-4, TST-049-5 | `sskDocumentPrint`, `sskTemplateList` |
| REQ-050 | UI-08, UI-10 | THR-003 | ALG-004, ALG-009 | TST-050-1, TST-050-2 | `sskDocumentIssue`, `sskOfficeHolderList` |
| REQ-051 | UI-05 | tidak ada | ALG-009 | TST-051-1, TST-051-2 | `sskDutyCostsReplace` |
| REQ-030 | UI-10 | tidak ada | tidak ada | TST-030-1, TST-030-2 | `sskUnitList`, `sskUnitCreate`, `sskUnitUpdate`, `sskOfficeSearch` |
| REQ-031 | UI-10 | THR-003 | ALG-003 | TST-031-1, TST-031-2, TST-031-3 | `sskOfficeHolderList`, `sskOfficeHolderAssign`, `sskOfficeHolderRevoke`, `sskAccountSearch` |
| REQ-032 | UI-11 | THR-007 | ALG-003 | TST-032-1, TST-032-2 | `sskApprovalPolicyList`, `sskApprovalPolicyCreate`, `sskApprovalPolicyPublish` |
| REQ-038 | UI-10 | tidak ada | ALG-007 | TST-038-1, TST-038-2 | `sskUnitCreate`, `sskUnitUpdate`, `sskOfficeSearch` |
| REQ-039 | UI-10 | tidak ada | ALG-007 | TST-039-1, TST-039-2 | `sskServiceAreasGet`, `sskServiceAreasReplace` |
| REQ-040 | UI-05, UI-11 | THR-007 | ALG-003 | TST-040-1, TST-040-2, TST-040-3 | `sskApprovalPreview`, `sskDutyOrderSubmit` |
| REQ-033 | UI-04 | THR-001 | ALG-007 | TST-033-1, TST-033-2, TST-033-3 | `sskDutyOrderGet`, `sskDutyOrderList` |
| REQ-034 | UI-06, UI-07 | THR-002 | tidak ada | TST-034-1, TST-034-2, TST-034-3, TST-034-4 | `sskDutyCostsGet` |
| REQ-035 | UI-05, UI-09 | THR-002 | tidak ada | TST-035-1, TST-035-2, TST-035-3 | `sskStaffSearch`, `sskDocumentPrint` |
| REQ-036 | UI-06 | THR-008 | tidak ada | TST-036-1, TST-036-2, TST-036-3, TST-036-4, TST-036-5, TST-036-6 | `sskDutyOrderTimeline` |
| REQ-037 | UI-01, UI-07 | tidak ada | tidak ada | TST-037-1, TST-037-2 | `sskApprovalTaskList`, `sskApprovalDecide` |
| REQ-041 | UI-03 | THR-015, THR-017 | ALG-008 | TST-041-1, TST-041-2 | `sskAgendaShareGet`, `sskAgendaSharePublish` |
| REQ-042 | UI-13 | THR-014, THR-018 | ALG-008 | TST-042-1, TST-042-2 | `sskExternalScheduleList`, `sskExternalScheduleGet` |
| REQ-043 | UI-13, UI-15 | THR-014 | ALG-008 | TST-043-1, TST-043-2 | `sskExternalScheduleList`, `sskNeighborhoodList`, `sskNeighborhoodCreate` |
| REQ-044 | UI-14 | THR-014 | ALG-008 | TST-044-1, TST-044-2 | `sskExternalSummaryGet` |
| REQ-045 | UI-03, UI-13 | THR-014 | ALG-008 | TST-045-1, TST-045-2 | `sskExternalScheduleAcknowledge`, `sskAgendaShareGet` |
| REQ-046 | UI-15 | THR-016 | ALG-008 | TST-046-1, TST-046-2 | `sskStakeholderList`, `sskStakeholderAssign`, `sskStakeholderRevoke` |
| REQ-047 | UI-13 | THR-015 | ALG-008 | TST-047-1, TST-047-2 | `sskExternalScheduleGet`, `sskExternalScheduleList` |
| REQ-048 | UI-03, UI-13 | tidak ada | ALG-001 | TST-048-1, TST-048-2 | `sskAgendaShareWithdraw`, `sskAgendaCancel`, `sskExternalScheduleGet` |
| REQ-052 | UI-18 | THR-007 | ALG-010 | TST-052-1, TST-052-2 | `sskIssuanceModeList`, `sskIssuanceModeCreate`, `sskIssuanceModePublish` |
| REQ-053 | UI-16 | THR-020 | ALG-010 | TST-053-1, TST-053-2 | `sskSignatureGet`, `sskUnsignedFileDownload` |
| REQ-054 | UI-16 | THR-003, THR-020 | ALG-010 | TST-054-1, TST-054-2 | `sskSignatureOtpRequest`, `sskSignatureCreate`, `sskSignatureGet` |
| REQ-055 | UI-16 | tidak ada | ALG-010 | TST-055-1, TST-055-2 | `sskSignerCertificateGet` |
| REQ-056 | UI-16 | THR-019 | ALG-010 | TST-056-1, TST-056-2 | `sskSignatureCreate` |
| REQ-057 | UI-16, UI-08 | THR-020 | ALG-010 | TST-057-1, TST-057-2 | `sskSignatureCreate`, `sskSignatureGet` |
| REQ-058 | UI-19 | THR-021 | ALG-010 | TST-058-1, TST-058-2 | `sskDocumentVerifyPublic` |
| REQ-059 | UI-08 | tidak ada | ALG-010 | TST-059-1, TST-059-2 | `sskDocumentSwitchToPaper` |
| REQ-060 | UI-17 | THR-010, THR-022 | ALG-011 | TST-060-1, TST-060-2 | `sskArchiveRegistrationList`, `sskArchiveRegistrationConfirm` |
| REQ-061 | UI-17 | tidak ada | ALG-011 | TST-061-1, TST-061-2 | `sskArchivePackageGet` |
| REQ-062 | UI-17, UI-01 | THR-022 | ALG-011 | TST-062-1, TST-062-2 | `sskArchiveRegistrationList`, `sskArchiveRegistrationConfirm` |
| REQ-063 | UI-17, UI-18 | THR-022, THR-023 | ALG-011 | TST-063-1, TST-063-2 | `sskArchiveRegistrationRetry`, `sskIssuanceModePublish` |
| REQ-064 | UI-22 | THR-001 | ALG-012 | TST-064-1, TST-064-2 | `sskGuestbookPointList`, `sskGuestbookPointCreate`, `sskGuestbookPointUpdate` |
| REQ-065 | UI-20, UI-21 | THR-026 | ALG-012 | TST-065-1, TST-065-2 | `sskGuestVisitCreate`, `sskGuestVisitList`, `sskGuestVisitGet` |
| REQ-066 | UI-20, UI-23 | tidak ada | ALG-012 | TST-066-1, TST-066-2 | `sskGuestVisitCheckOut`, `sskGuestSelfCheckOut` |
| REQ-067 | UI-22, UI-23 | THR-024, THR-027 | ALG-012 | TST-067-1, TST-067-2 | `sskGuestFormGet`, `sskGuestSessionStart`, `sskGuestSelfVisitCreate`, `sskGuestbookPointQrGet`, `sskGuestbookPointRotateQr`, `sskGuestbookPointUpdate` |
| REQ-068 | UI-22, UI-23 | THR-025 | ALG-012 | TST-068-1, TST-068-2 | `sskGuestbookPointCreate`, `sskGuestbookPointUpdate`, `sskGuestFormGet`, `sskGuestSessionStart` |
| REQ-069 | UI-21, UI-23 | THR-026 | ALG-012 | TST-069-1, TST-069-2 | `sskGuestVisitCreate`, `sskGuestSelfVisitCreate`, `sskGuestVisitContactGet` |
| REQ-070 | UI-20 | THR-026 | ALG-012 | TST-070-1, TST-070-2 | `sskGuestVisitList` |
| REQ-071 | UI-24 | THR-026 | ALG-012 | TST-071-1, TST-071-2 | `sskGuestReportGet`, `sskGuestExportCreate` |
| REQ-072 | UI-20, UI-21, UI-23 | THR-026 | ALG-012 | TST-072-1, TST-072-2 | `sskGuestVisitList`, `sskGuestVisitGet`, `sskGuestVisitCreate`, `sskGuestSelfVisitCreate`, `sskGuestVisitContactGet`, `sskGuestExportCreate` |
| REQ-073 | UI-21 | THR-024 | ALG-012 | TST-073-1, TST-073-2 | `sskGuestVisitCorrect`, `sskGuestVisitCancel`, `sskGuestVisitGet` |
| REQ-074 | UI-21, UI-23 | THR-028 | ALG-012 | TST-074-1, TST-074-2, TST-074-3, TST-074-4 | `sskGuestVisitCreate`, `sskGuestSelfVisitCreate` |
| REQ-075 | UI-01, UI-21 | THR-028 | ALG-012 | TST-075-1, TST-075-2, TST-075-3, TST-075-4 | `sskGuestVisitPhotoGet`, `sskGuestVisitList`, `sskGuestExportCreate` |
| REQ-076 | UI-21 | THR-028 | ALG-012 | TST-076-1, TST-076-2 | `sskGuestVisitPhotoGet` |
| REQ-077 | UI-01, UI-03, UI-07, UI-08, UI-10, UI-11, UI-12 | THR-008 | tidak ada | TST-077-1, TST-077-2, TST-077-3 | `sskApprovalTaskList`, `sskApprovalDecide`, `sskUnitCreate` |
| REQ-078 | UI-05, UI-10 | THR-002, THR-006 | ALG-007, ALG-009 | TST-078-1, TST-078-2, TST-078-3, TST-078-4, TST-078-5, TST-078-6, TST-078-7, TST-078-8, TST-078-9, TST-078-10, TST-078-11, TST-078-12 | `sskStaffPositionList`, `sskStaffPositionRecord`, `sskApprovalPreview` |
| REQ-079 | UI-05, UI-25 | THR-006 | ALG-009 | TST-079-1, TST-079-2, TST-079-3, TST-079-4, TST-079-5, TST-079-6, TST-079-7, TST-079-8 | `sskBudgetCodeList`, `sskBudgetCodeCreate`, `sskBudgetCodeUpdate`, `sskDutyCostsReplace`, `sskDutyOrderSubmit` |
| REQ-080 | UI-09, UI-10 | THR-011 | ALG-009 | TST-080-1, TST-080-2, TST-080-3, TST-080-4, TST-080-5, TST-080-6, TST-080-7, TST-080-8 | `sskLogoList`, `sskLogoImage`, `sskLogoUpload`, `sskLogoRetire`, `sskDocumentIssue`, `sskDocumentPrint` |
| REQ-081 | UI-03, UI-05, UI-06, UI-07, UI-08, UI-10, UI-12, UI-25 | THR-029 | ALG-013 | TST-081-1, TST-081-2, TST-081-3, TST-081-4, TST-081-5, TST-081-6, TST-081-7, TST-081-8, TST-081-9, TST-081-10, TST-081-11 | `sskAgendaCreate`, `sskAgendaUpdate`, `sskAgendaReturn`, `sskAgendaCancel`, `sskDutyOrderCreate`, `sskDutyOrderUpdate`, `sskDutyCostsReplace`, `sskDutyOrderCancel`, `sskApprovalDecide`, `sskDocumentRevoke`, `sskUnitCreate`, `sskUnitUpdate`, `sskOfficeHolderAssign`, `sskOfficeHolderRevoke`, `sskStaffPositionRecord`, `sskBudgetCodeCreate`, `sskBudgetCodeUpdate`, `sskTemplateCreate` |
| REQ-082 | UI-01 | THR-001 | tidak ada | TST-082-1, TST-082-2, TST-082-3, TST-082-4, TST-082-5, TST-082-6, TST-082-7, TST-082-8, TST-082-9 | `sskAgendaList`, `sskDutyOrderList`, `sskApprovalTaskList` |

## Layar ke kebutuhan

| Layar | Nama | Templat | Menu | Kebutuhan |
| --- | --- | --- | --- | --- |
| UI-01 | Beranda | T6 | Ringkasan | REQ-021, REQ-022, REQ-037, REQ-062, REQ-075, REQ-077, REQ-082 |
| UI-02 | Daftar dan kalender agenda | T1 | Agenda | REQ-001, REQ-002, REQ-003 |
| UI-03 | Detail agenda | T3 | Agenda | REQ-001, REQ-002, REQ-004, REQ-005, REQ-041, REQ-045, REQ-048, REQ-077, REQ-081 |
| UI-04 | Daftar Surat Tugas | T1 | Surat Tugas | REQ-013, REQ-033 |
| UI-05 | Wizard Surat Tugas | T4 | Surat Tugas | REQ-005, REQ-006, REQ-007, REQ-008, REQ-009, REQ-010, REQ-011, REQ-013, REQ-014, REQ-018, REQ-051, REQ-040, REQ-035, REQ-078, REQ-079, REQ-081 |
| UI-06 | Detail Surat Tugas dan garis waktu | T3 | Surat Tugas | REQ-005, REQ-011, REQ-012, REQ-013, REQ-015, REQ-020, REQ-034, REQ-036, REQ-081 |
| UI-07 | Antrean dan tinjauan persetujuan | T5 | Persetujuan | REQ-005, REQ-010, REQ-015, REQ-016, REQ-017, REQ-018, REQ-019, REQ-020, REQ-021, REQ-034, REQ-037, REQ-077, REQ-081 |
| UI-08 | Penerbitan dokumen | T5 | Dokumen | REQ-023, REQ-024, REQ-025, REQ-026, REQ-027, REQ-028, REQ-050, REQ-057, REQ-059, REQ-077, REQ-081 |
| UI-09 | Pratinjau cetak | cetak | Dokumen | REQ-025, REQ-026, REQ-049, REQ-035, REQ-080 |
| UI-10 | Unit dan pejabat | T5 | Data induk | REQ-017, REQ-050, REQ-030, REQ-031, REQ-038, REQ-039, REQ-077, REQ-078, REQ-080, REQ-081 |
| UI-11 | Alur persetujuan | T5 | Data induk | REQ-014, REQ-016, REQ-032, REQ-040, REQ-077 |
| UI-12 | Templat naskah | T5 | Data induk | REQ-029, REQ-049, REQ-077, REQ-081 |
| UI-13 | Jadwal wilayah | T1 | Mitra | REQ-042, REQ-043, REQ-045, REQ-047, REQ-048 |
| UI-14 | Rekap kegiatan | T6 | Mitra | REQ-044 |
| UI-15 | Akses mitra dan RT RW | T5 | Data induk | REQ-043, REQ-046 |
| UI-16 | Tanda tangan elektronik | T3 | Dokumen | REQ-053, REQ-054, REQ-055, REQ-056, REQ-057 |
| UI-17 | Antrean SRIKANDI | T5 | Dokumen | REQ-060, REQ-061, REQ-062, REQ-063 |
| UI-18 | Jalur naskah dan sambungan | T5 | Data induk | REQ-052, REQ-063 |
| UI-19 | Keaslian dokumen | publik | Publik | REQ-058 |
| UI-20 | Buku tamu harian | T1 | Buku tamu | REQ-065, REQ-066, REQ-070, REQ-072 |
| UI-21 | Isian dan rincian kunjungan | T4 | Buku tamu | REQ-065, REQ-069, REQ-072, REQ-073, REQ-074, REQ-075, REQ-076 |
| UI-22 | Titik buku tamu, QR, dan kata sandi | T5 | Data induk | REQ-064, REQ-067, REQ-068 |
| UI-23 | Formulir tamu dari QR | publik | Tamu | REQ-066, REQ-067, REQ-068, REQ-069, REQ-072, REQ-074 |
| UI-24 | Rekap dan cetak buku tamu | T6 | Buku tamu | REQ-071 |
| UI-25 | Sumber dana dan rekening | T5 | Data induk | REQ-079, REQ-081 |
