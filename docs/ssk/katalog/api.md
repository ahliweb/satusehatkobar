# Katalog operasi API

> Dihasilkan dari `docs/ssk/kontrak/openapi.yaml` dan `docs/ssk/kontrak/asyncapi.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

| Operasi | Rute | Izin | Kebutuhan |
| --- | --- | --- | --- |
| `sskAgendaList` | GET /api/v1/ssk/agendas | `ssk.agendas.read` | REQ-002, REQ-003, REQ-082 |
| `sskAgendaCreate` | POST /api/v1/ssk/agendas | `ssk.agendas.create` | REQ-001, REQ-081 |
| `sskAgendaGet` | GET /api/v1/ssk/agendas/{agendaId} | `ssk.agendas.read` | REQ-002, REQ-003, REQ-004, REQ-005 |
| `sskAgendaUpdate` | PATCH /api/v1/ssk/agendas/{agendaId} | `ssk.agendas.update` | REQ-001, REQ-081 |
| `sskAgendaPropose` | POST /api/v1/ssk/agendas/{agendaId}/propose | `ssk.agendas.update` | REQ-002 |
| `sskAgendaConfirm` | POST /api/v1/ssk/agendas/{agendaId}/confirm | `ssk.agendas.approve` | REQ-002 |
| `sskAgendaReturn` | POST /api/v1/ssk/agendas/{agendaId}/return | `ssk.agendas.approve` | REQ-002, REQ-081 |
| `sskAgendaCancel` | POST /api/v1/ssk/agendas/{agendaId}/cancel | `ssk.agendas.cancel` | REQ-004, REQ-048, REQ-081 |
| `sskDutyOrderList` | GET /api/v1/ssk/duty-orders | `ssk.duty_orders.read` | REQ-013, REQ-033, REQ-082 |
| `sskDutyOrderCreate` | POST /api/v1/ssk/duty-orders | `ssk.duty_orders.create` | REQ-005, REQ-006, REQ-081 |
| `sskDutyOrderGet` | GET /api/v1/ssk/duty-orders/{dutyOrderId} | `ssk.duty_orders.read` | REQ-005, REQ-013, REQ-033 |
| `sskDutyOrderUpdate` | PATCH /api/v1/ssk/duty-orders/{dutyOrderId} | `ssk.duty_orders.update` | REQ-006, REQ-007, REQ-008, REQ-081 |
| `sskDutyCostsGet` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/costs | `ssk.duty_costs.read` | REQ-009, REQ-034 |
| `sskDutyCostsReplace` | PUT /api/v1/ssk/duty-orders/{dutyOrderId}/costs | `ssk.duty_costs.update` | REQ-009, REQ-051, REQ-079, REQ-081 |
| `sskDutyConflictCheck` | POST /api/v1/ssk/duty-conflicts | `ssk.duty_orders.read` | REQ-010 |
| `sskApprovalPreview` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/approval-preview | `ssk.duty_orders.read` | REQ-014, REQ-015, REQ-018, REQ-040, REQ-078 |
| `sskDutyOrderSubmit` | POST /api/v1/ssk/duty-orders/{dutyOrderId}/submit | `ssk.duty_submissions.create` | REQ-010, REQ-011, REQ-014, REQ-015, REQ-020, REQ-040, REQ-079 |
| `sskDutyOrderCancel` | POST /api/v1/ssk/duty-orders/{dutyOrderId}/cancel | `ssk.duty_orders.cancel` | REQ-012, REQ-081 |
| `sskDutyOrderTimeline` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/timeline | `ssk.duty_orders.read` | REQ-013, REQ-020, REQ-036 |
| `sskApprovalTaskList` | GET /api/v1/ssk/approval-tasks | `ssk.duty_decisions.approve` | REQ-021, REQ-022, REQ-037, REQ-077, REQ-082 |
| `sskApprovalDecide` | POST /api/v1/ssk/approval-tasks/{taskId}/decisions | `ssk.duty_decisions.approve` | REQ-016, REQ-017, REQ-018, REQ-019, REQ-037, REQ-077, REQ-081 |
| `sskDocumentList` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/documents | `ssk.documents.read` | REQ-026 |
| `sskDocumentIssue` | POST /api/v1/ssk/duty-orders/{dutyOrderId}/documents | `ssk.documents.publish` | REQ-023, REQ-025, REQ-050, REQ-080 |
| `sskDocumentGet` | GET /api/v1/ssk/documents/{documentId} | `ssk.documents.read` | REQ-025 |
| `sskDocumentPrint` | GET /api/v1/ssk/documents/{documentId}/print | `ssk.documents.read` | REQ-026, REQ-035, REQ-049, REQ-080 |
| `sskSignedFileUpload` | POST /api/v1/ssk/documents/{documentId}/signed-files | `ssk.documents.update` | REQ-027 |
| `sskSignedFileDownload` | GET /api/v1/ssk/documents/{documentId}/signed-files/{fileId} | `ssk.documents.read` | REQ-027 |
| `sskDocumentRevoke` | POST /api/v1/ssk/documents/{documentId}/revoke | `ssk.documents.revoke` | REQ-024, REQ-028, REQ-081 |
| `sskNumberLedger` | GET /api/v1/ssk/document-numbers | `ssk.documents.read` | REQ-024 |
| `sskUnitList` | GET /api/v1/ssk/units | `ssk.units.read` | REQ-001, REQ-006, REQ-030 |
| `sskUnitCreate` | POST /api/v1/ssk/units | `ssk.units.manage` | REQ-030, REQ-038, REQ-077, REQ-081 |
| `sskUnitUpdate` | PATCH /api/v1/ssk/units/{unitId} | `ssk.units.manage` | REQ-030, REQ-038, REQ-081 |
| `sskOfficeSearch` | GET /api/v1/ssk/offices | `ssk.units.manage` | REQ-030, REQ-038 |
| `sskAccountSearch` | GET /api/v1/ssk/accounts | `ssk.units.manage` | REQ-031 |
| `sskStaffSearch` | GET /api/v1/ssk/staff | `ssk.units.read` | REQ-007, REQ-035 |
| `sskStaffPositionList` | GET /api/v1/ssk/staff-positions | `ssk.units.manage` | REQ-078 |
| `sskStaffPositionRecord` | POST /api/v1/ssk/staff-positions | `ssk.units.manage` | REQ-078, REQ-081 |
| `sskBudgetCodeList` | GET /api/v1/ssk/budget-codes | `ssk.budget_codes.read` | REQ-079 |
| `sskBudgetCodeCreate` | POST /api/v1/ssk/budget-codes | `ssk.budget_codes.manage` | REQ-077, REQ-079, REQ-081 |
| `sskBudgetCodeUpdate` | PATCH /api/v1/ssk/budget-codes/{budgetCodeId} | `ssk.budget_codes.manage` | REQ-079, REQ-081 |
| `sskLogoList` | GET /api/v1/ssk/logos | `ssk.units.read` | REQ-080 |
| `sskLogoUpload` | POST /api/v1/ssk/logos | `ssk.units.manage` | REQ-077, REQ-080 |
| `sskLogoImage` | GET /api/v1/ssk/logos/{logoId}/image | `ssk.units.read` | REQ-080 |
| `sskLogoRetire` | POST /api/v1/ssk/logos/{logoId}/retire | `ssk.units.manage` | REQ-077, REQ-080 |
| `sskOfficeHolderList` | GET /api/v1/ssk/office-holders | `ssk.office_holders.read` | REQ-031, REQ-050 |
| `sskOfficeHolderAssign` | POST /api/v1/ssk/office-holders | `ssk.office_holders.assign` | REQ-031, REQ-081 |
| `sskOfficeHolderRevoke` | POST /api/v1/ssk/office-holders/{officeHolderId}/revoke | `ssk.office_holders.revoke` | REQ-031, REQ-081 |
| `sskApprovalPolicyList` | GET /api/v1/ssk/approval-policies | `ssk.approval_policies.read` | REQ-032 |
| `sskApprovalPolicyCreate` | POST /api/v1/ssk/approval-policies | `ssk.approval_policies.configure` | REQ-032 |
| `sskApprovalPolicyPublish` | POST /api/v1/ssk/approval-policies/{policyId}/publish | `ssk.approval_policies.publish` | REQ-016, REQ-032 |
| `sskTemplateList` | GET /api/v1/ssk/document-templates | `ssk.document_templates.read` | REQ-029, REQ-049 |
| `sskTemplateCreate` | POST /api/v1/ssk/document-templates | `ssk.document_templates.configure` | REQ-029, REQ-081 |
| `sskTemplatePublish` | POST /api/v1/ssk/document-templates/{templateId}/publish | `ssk.document_templates.publish` | REQ-029 |
| `sskServiceAreasGet` | GET /api/v1/ssk/units/{unitId}/service-areas | `ssk.units.read` | REQ-039 |
| `sskServiceAreasReplace` | PUT /api/v1/ssk/units/{unitId}/service-areas | `ssk.units.manage` | REQ-039 |
| `sskNeighborhoodList` | GET /api/v1/ssk/neighborhoods | `ssk.neighborhoods.read` | REQ-043 |
| `sskNeighborhoodCreate` | POST /api/v1/ssk/neighborhoods | `ssk.neighborhoods.manage` | REQ-043 |
| `sskStakeholderList` | GET /api/v1/ssk/stakeholders | `ssk.stakeholders.read` | REQ-046 |
| `sskStakeholderAssign` | POST /api/v1/ssk/stakeholders | `ssk.stakeholders.assign` | REQ-046 |
| `sskStakeholderRevoke` | POST /api/v1/ssk/stakeholders/{stakeholderId}/revoke | `ssk.stakeholders.revoke` | REQ-046 |
| `sskAgendaShareGet` | GET /api/v1/ssk/agendas/{agendaId}/share | `ssk.agenda_shares.read` | REQ-041, REQ-045 |
| `sskAgendaSharePublish` | POST /api/v1/ssk/agendas/{agendaId}/share | `ssk.agenda_shares.publish` | REQ-041 |
| `sskAgendaShareWithdraw` | POST /api/v1/ssk/agendas/{agendaId}/share/withdraw | `ssk.agenda_shares.revoke` | REQ-048 |
| `sskExternalScheduleList` | GET /api/v1/ssk/external/schedules | `ssk.regional_schedules.read` | REQ-042, REQ-043, REQ-047 |
| `sskExternalScheduleGet` | GET /api/v1/ssk/external/schedules/{shareId} | `ssk.regional_schedules.read` | REQ-042, REQ-047, REQ-048 |
| `sskExternalScheduleAcknowledge` | POST /api/v1/ssk/external/schedules/{shareId}/acknowledgement | `ssk.share_acknowledgements.create` | REQ-045 |
| `sskExternalSummaryGet` | GET /api/v1/ssk/external/summary | `ssk.regional_summaries.read` | REQ-044 |
| `sskIssuanceModeList` | GET /api/v1/ssk/issuance-modes | `ssk.issuance_modes.read` | REQ-052 |
| `sskIssuanceModeCreate` | POST /api/v1/ssk/issuance-modes | `ssk.issuance_modes.configure` | REQ-052 |
| `sskIssuanceModePublish` | POST /api/v1/ssk/issuance-modes/{issuanceModeId}/publish | `ssk.issuance_modes.publish` | REQ-052, REQ-063 |
| `sskSignerCertificateGet` | GET /api/v1/ssk/signer-certificate | `ssk.signatures.create` | REQ-055 |
| `sskSignatureGet` | GET /api/v1/ssk/documents/{documentId}/signature | `ssk.signatures.read` | REQ-053, REQ-054, REQ-057 |
| `sskSignatureCreate` | POST /api/v1/ssk/documents/{documentId}/signature | `ssk.signatures.create` | REQ-054, REQ-056, REQ-057 |
| `sskUnsignedFileDownload` | GET /api/v1/ssk/documents/{documentId}/unsigned-file | `ssk.signatures.read` | REQ-053 |
| `sskSignatureOtpRequest` | POST /api/v1/ssk/documents/{documentId}/signature/otp | `ssk.signatures.create` | REQ-054 |
| `sskDocumentSwitchToPaper` | POST /api/v1/ssk/documents/{documentId}/paper | `ssk.documents.update` | REQ-059 |
| `sskArchiveRegistrationList` | GET /api/v1/ssk/archive-registrations | `ssk.archive_registrations.read` | REQ-060, REQ-062 |
| `sskArchivePackageGet` | GET /api/v1/ssk/archive-registrations/{registrationId}/package | `ssk.archive_registrations.read` | REQ-061 |
| `sskArchiveRegistrationConfirm` | POST /api/v1/ssk/archive-registrations/{registrationId}/confirm | `ssk.archive_registrations.update` | REQ-060, REQ-062 |
| `sskArchiveRegistrationRetry` | POST /api/v1/ssk/archive-registrations/{registrationId}/retry | `ssk.archive_registrations.create` | REQ-063 |
| `sskDocumentVerifyPublic` | GET /api/v1/ssk/public/documents/{verificationCode} | publik | REQ-058 |
| `sskGuestbookPointList` | GET /api/v1/ssk/guestbook-points | `ssk.guestbook_points.read` | REQ-064 |
| `sskGuestbookPointCreate` | POST /api/v1/ssk/guestbook-points | `ssk.guestbook_points.configure` | REQ-064, REQ-068 |
| `sskGuestbookPointUpdate` | PATCH /api/v1/ssk/guestbook-points/{pointId} | `ssk.guestbook_points.configure` | REQ-064, REQ-067, REQ-068 |
| `sskGuestbookPointQrGet` | GET /api/v1/ssk/guestbook-points/{pointId}/qr | `ssk.guestbook_points.read` | REQ-067 |
| `sskGuestbookPointRotateQr` | POST /api/v1/ssk/guestbook-points/{pointId}/qr-rotations | `ssk.guestbook_points.configure` | REQ-067 |
| `sskGuestVisitList` | GET /api/v1/ssk/guest-visits | `ssk.guest_visits.read` | REQ-065, REQ-070, REQ-072, REQ-075 |
| `sskGuestVisitCreate` | POST /api/v1/ssk/guest-visits | `ssk.guest_visits.create` | REQ-065, REQ-069, REQ-072, REQ-074 |
| `sskGuestVisitGet` | GET /api/v1/ssk/guest-visits/{visitId} | `ssk.guest_visits.read` | REQ-065, REQ-072, REQ-073 |
| `sskGuestVisitCorrect` | PATCH /api/v1/ssk/guest-visits/{visitId} | `ssk.guest_visits.update` | REQ-073 |
| `sskGuestVisitCheckOut` | POST /api/v1/ssk/guest-visits/{visitId}/check-out | `ssk.guest_visits.update` | REQ-066 |
| `sskGuestVisitCancel` | POST /api/v1/ssk/guest-visits/{visitId}/cancel | `ssk.guest_visits.cancel` | REQ-073 |
| `sskGuestVisitContactGet` | GET /api/v1/ssk/guest-visits/{visitId}/contact | `ssk.guest_contacts.read` | REQ-069, REQ-072 |
| `sskGuestVisitPhotoGet` | GET /api/v1/ssk/guest-visits/{visitId}/photo | `ssk.guest_photos.read` | REQ-075, REQ-076 |
| `sskGuestReportGet` | GET /api/v1/ssk/guest-reports | `ssk.guest_reports.read` | REQ-071 |
| `sskGuestExportCreate` | POST /api/v1/ssk/guest-exports | `ssk.guest_reports.export` | REQ-071, REQ-072, REQ-075 |
| `sskGuestFormGet` | GET /api/v1/ssk/guest/{qrToken} | `ssk.guest_forms.read` | REQ-067, REQ-068 |
| `sskGuestSessionStart` | POST /api/v1/ssk/guest/{qrToken}/sessions | `ssk.guest_sessions.create` | REQ-067, REQ-068 |
| `sskGuestSelfVisitCreate` | POST /api/v1/ssk/guest/{qrToken}/visits | `ssk.guest_self_visits.create` | REQ-067, REQ-069, REQ-072, REQ-074 |
| `sskGuestSelfCheckOut` | POST /api/v1/ssk/guest/{qrToken}/visits/{visitId}/check-out | `ssk.guest_self_visits.update` | REQ-066 |

## Peristiwa

| Peristiwa | Produsen | Konsumen |
| --- | --- | --- |
| `awcms.ssk.duty-order.step-opened` | `sskDutyOrderSubmit`, `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pemegang jabatan langkah itu |
| `awcms.ssk.duty-order.returned` | `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat |
| `awcms.ssk.duty-order.rejected` | `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat |
| `awcms.ssk.duty-order.approved` | `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: operator surat lembaga |
| `awcms.ssk.document.issued` | `sskDocumentIssue` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat dan pelaksana |
| `awcms.ssk.document.electronically-signed` | `sskSignatureCreate` | ssk.archive_registrar: membuat satu baris antrean arsip SRIKANDI per dokumen |
| `awcms.ssk.document.revoked` | `sskDocumentRevoke` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat dan pelaksana |
