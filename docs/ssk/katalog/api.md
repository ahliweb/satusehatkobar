# Katalog operasi API

> Dihasilkan dari `docs/ssk/kontrak/openapi.yaml` dan `docs/ssk/kontrak/asyncapi.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

| Operasi | Rute | Izin | Kebutuhan |
| --- | --- | --- | --- |
| `sskAgendaList` | GET /api/v1/ssk/agendas | `ssk.agendas.read` | REQ-003 |
| `sskAgendaCreate` | POST /api/v1/ssk/agendas | `ssk.agendas.create` | REQ-001 |
| `sskAgendaGet` | GET /api/v1/ssk/agendas/{agendaId} | `ssk.agendas.read` | REQ-003 |
| `sskAgendaUpdate` | PATCH /api/v1/ssk/agendas/{agendaId} | `ssk.agendas.update` | REQ-001 |
| `sskAgendaPropose` | POST /api/v1/ssk/agendas/{agendaId}/propose | `ssk.agendas.update` | REQ-002 |
| `sskAgendaConfirm` | POST /api/v1/ssk/agendas/{agendaId}/confirm | `ssk.agendas.approve` | REQ-002 |
| `sskAgendaReturn` | POST /api/v1/ssk/agendas/{agendaId}/return | `ssk.agendas.approve` | REQ-002 |
| `sskAgendaCancel` | POST /api/v1/ssk/agendas/{agendaId}/cancel | `ssk.agendas.cancel` | REQ-004 |
| `sskDutyOrderList` | GET /api/v1/ssk/duty-orders | `ssk.duty_orders.read` | REQ-013, REQ-033 |
| `sskDutyOrderCreate` | POST /api/v1/ssk/duty-orders | `ssk.duty_orders.create` | REQ-005, REQ-006 |
| `sskDutyOrderGet` | GET /api/v1/ssk/duty-orders/{dutyOrderId} | `ssk.duty_orders.read` | REQ-013, REQ-033 |
| `sskDutyOrderUpdate` | PATCH /api/v1/ssk/duty-orders/{dutyOrderId} | `ssk.duty_orders.update` | REQ-006, REQ-007, REQ-008 |
| `sskDutyCostsGet` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/costs | `ssk.duty_costs.read` | REQ-009, REQ-034 |
| `sskDutyCostsReplace` | PUT /api/v1/ssk/duty-orders/{dutyOrderId}/costs | `ssk.duty_costs.update` | REQ-009 |
| `sskDutyConflictCheck` | POST /api/v1/ssk/duty-conflicts | `ssk.duty_orders.read` | REQ-010 |
| `sskApprovalPreview` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/approval-preview | `ssk.duty_orders.read` | REQ-014, REQ-015, REQ-018 |
| `sskDutyOrderSubmit` | POST /api/v1/ssk/duty-orders/{dutyOrderId}/submit | `ssk.duty_submissions.create` | REQ-010, REQ-011, REQ-014, REQ-015, REQ-020 |
| `sskDutyOrderCancel` | POST /api/v1/ssk/duty-orders/{dutyOrderId}/cancel | `ssk.duty_orders.cancel` | REQ-012 |
| `sskDutyOrderTimeline` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/timeline | `ssk.duty_orders.read` | REQ-013, REQ-020, REQ-036 |
| `sskApprovalTaskList` | GET /api/v1/ssk/approval-tasks | `ssk.duty_decisions.approve` | REQ-021, REQ-022, REQ-037 |
| `sskApprovalDecide` | POST /api/v1/ssk/approval-tasks/{taskId}/decisions | `ssk.duty_decisions.approve` | REQ-016, REQ-017, REQ-018, REQ-019, REQ-037 |
| `sskDocumentList` | GET /api/v1/ssk/duty-orders/{dutyOrderId}/documents | `ssk.documents.read` | REQ-026 |
| `sskDocumentIssue` | POST /api/v1/ssk/duty-orders/{dutyOrderId}/documents | `ssk.documents.publish` | REQ-023, REQ-025 |
| `sskDocumentGet` | GET /api/v1/ssk/documents/{documentId} | `ssk.documents.read` | REQ-025 |
| `sskDocumentPrint` | GET /api/v1/ssk/documents/{documentId}/print | `ssk.documents.read` | REQ-026, REQ-035 |
| `sskSignedFileUpload` | POST /api/v1/ssk/documents/{documentId}/signed-files | `ssk.documents.update` | REQ-027 |
| `sskSignedFileDownload` | GET /api/v1/ssk/documents/{documentId}/signed-files/{fileId} | `ssk.documents.read` | REQ-027 |
| `sskDocumentRevoke` | POST /api/v1/ssk/documents/{documentId}/revoke | `ssk.documents.revoke` | REQ-024, REQ-028 |
| `sskNumberLedger` | GET /api/v1/ssk/document-numbers | `ssk.documents.read` | REQ-024 |
| `sskUnitList` | GET /api/v1/ssk/units | `ssk.units.read` | REQ-030 |
| `sskUnitCreate` | POST /api/v1/ssk/units | `ssk.units.manage` | REQ-030 |
| `sskUnitUpdate` | PATCH /api/v1/ssk/units/{unitId} | `ssk.units.manage` | REQ-030 |
| `sskStaffSearch` | GET /api/v1/ssk/staff | `ssk.units.read` | REQ-007, REQ-035 |
| `sskOfficeHolderList` | GET /api/v1/ssk/office-holders | `ssk.office_holders.read` | REQ-031 |
| `sskOfficeHolderAssign` | POST /api/v1/ssk/office-holders | `ssk.office_holders.assign` | REQ-031 |
| `sskOfficeHolderRevoke` | POST /api/v1/ssk/office-holders/{officeHolderId}/revoke | `ssk.office_holders.revoke` | REQ-031 |
| `sskApprovalPolicyList` | GET /api/v1/ssk/approval-policies | `ssk.approval_policies.read` | REQ-032 |
| `sskApprovalPolicyCreate` | POST /api/v1/ssk/approval-policies | `ssk.approval_policies.configure` | REQ-032 |
| `sskApprovalPolicyPublish` | POST /api/v1/ssk/approval-policies/{policyId}/publish | `ssk.approval_policies.publish` | REQ-016, REQ-032 |
| `sskTemplateList` | GET /api/v1/ssk/document-templates | `ssk.document_templates.read` | REQ-029 |
| `sskTemplateCreate` | POST /api/v1/ssk/document-templates | `ssk.document_templates.configure` | REQ-029 |
| `sskTemplatePublish` | POST /api/v1/ssk/document-templates/{templateId}/publish | `ssk.document_templates.publish` | REQ-029 |

## Peristiwa

| Peristiwa | Produsen | Konsumen |
| --- | --- | --- |
| `awcms.ssk.duty-order.step-opened` | `sskDutyOrderSubmit`, `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pemegang jabatan langkah itu |
| `awcms.ssk.duty-order.returned` | `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat |
| `awcms.ssk.duty-order.rejected` | `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat |
| `awcms.ssk.duty-order.approved` | `sskApprovalDecide` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: operator surat lembaga |
| `awcms.ssk.document.issued` | `sskDocumentIssue` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat dan pelaksana |
| `awcms.ssk.document.revoked` | `sskDocumentRevoke` | ssk.push_enqueuer: menulis satu baris ke antrean push_delivery; mati selama PUSH_ENABLED=false. Penerima: pembuat dan pelaksana |
