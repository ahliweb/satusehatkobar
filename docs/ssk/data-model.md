# Model data

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-15`
- Changeset: `Langkah 5: ERD dan aturan integritas slice S1.`

Kolom, kelas data, dan retensi setiap tabel ada di [katalog model data](katalog/model-data.md), yang dihasilkan dari `spec/data-model.yaml`. Belum ada satu pun tabel ini di database.

## 1. ERD

```mermaid
erDiagram
    UNITS ||--o{ AGENDAS : menyelenggarakan
    UNITS ||--o{ OFFICE_HOLDERS : memiliki
    UNITS ||--o{ STAFF_POSITIONS : menempatkan
    AGENDAS ||--o{ AGENDA_EVENTS : mencatat
    AGENDAS |o--o{ DUTY_ORDERS : mendasari
    UNITS ||--o{ DUTY_ORDERS : membuat
    DUTY_ORDERS ||--|{ DUTY_ORDER_MEMBERS : menugaskan
    DUTY_ORDERS ||--|{ DUTY_ORDER_DESTINATIONS : menuju
    DUTY_ORDERS ||--o{ DUTY_ORDER_COST_LINES : merencanakan
    DUTY_ORDERS ||--o{ DUTY_ORDER_ROUNDS : diajukan
    APPROVAL_POLICIES ||--|{ APPROVAL_POLICY_STEPS : menyusun
    APPROVAL_POLICIES ||--o{ DUTY_ORDER_ROUNDS : dipakai
    DUTY_ORDER_ROUNDS ||--|{ APPROVAL_STEPS : melalui
    APPROVAL_STEPS ||--o| APPROVAL_DECISIONS : diputus
    OFFICE_HOLDERS ||--o{ APPROVAL_DECISIONS : berwenang
    DUTY_ORDERS ||--o{ DOCUMENTS : menghasilkan
    NUMBER_SEQUENCES ||--o{ DOCUMENT_NUMBERS : mengeluarkan
    DOCUMENT_NUMBERS ||--|| DOCUMENTS : menomori
    DOCUMENT_TEMPLATES ||--o{ DOCUMENTS : membentuk
    DOCUMENTS ||--o{ DOCUMENT_FILES : dipindai
```

Diagram menunjukkan 19 tabel dengan ST sebagai pusat; putaran memisahkan isi yang diajukan dari draf yang masih dapat berubah.

## 2. Aturan untuk semua tabel

1. Prefix `awcms_ssk_`, kunci `uuid`, dan kolom `tenant_id`.
2. `ENABLE` dan `FORCE ROW LEVEL SECURITY` dengan kebijakan per tenant.
3. Kunci asing antar tabel SSK memakai pasangan `(tenant_id, id)`, sehingga baris tidak dapat menunjuk tenant lain.
4. Peran `awcms_app` hanya mendapat hak yang dibutuhkan. Tabel riwayat, putaran, keputusan, dan nomor tidak mendapat `UPDATE` atau `DELETE` umum.
5. Waktu disimpan UTC. Tanggal perjalanan bertipe `date` dan berarti tanggal WIB.
6. Uang bertipe `numeric(14,2)` dan melintasi API sebagai string.

## 3. Mengapa putaran menyimpan cuplikan

Pegawai pindah, jabatan berubah, dan templat diperbarui. Pejabat menyetujui keadaan pada saat itu, sehingga isi lengkapnya disimpan bersama sidik jarinya. Biayanya: NIP tersalin ke cuplikan. Karena itu tabel putaran dan dokumen berkelas S2 dan mengikuti retensi ST.

## 4. Tabel yang ditolak

| Usulan lama | Alasan tidak dibuat |
| --- | --- |
| Tabel pegawai SSK | Sudah ada `awcms_hr_employments`; salinan akan menyimpang |
| Tabel log SSK | Audit memakai `recordAuditEvent` |
| Tabel notifikasi SSK | Penanda tugas dihitung langsung dari antrean, jadi tidak dapat basi. Notifikasi perangkat memakai antrean `push_delivery` |
| Kolom total biaya di ST | Dapat dihitung; dua sumber angka berarti dua kebenaran |

## 5. Data awal

Tidak ada data nyata di repo. Unit, pejabat, dan templat daerah dimasukkan admin lewat layar, atau lewat impor yang dirancang bila jumlahnya membutuhkan. Uji memakai nama seperti "Pegawai Contoh 01".

## Changelog

### 2026-12-15 - v0.1.0

- Versi awal.
