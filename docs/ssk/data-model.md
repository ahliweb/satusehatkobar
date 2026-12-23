# Model data

## Metadata

- Version: `v0.3.4`
- Last updated: `2026-12-24`
- Changeset: `Bentuk teks yang disimpan (REQ-081, #276). Sebelumnya: ERD S1 memuat logo kop surat; jumlahnya 23 tabel (REQ-080, #251). Sebelumnya: ERD S1 memuat daftar sumber dana dan kode rekening; jumlahnya 22 tabel (REQ-079, #260). Sebelumnya: ERD S1 memuat tabel bagian putaran; jumlahnya 21 tabel. Sebelumnya: Putaran menyimpan cuplikan tersamar; NIP lengkap dan biaya dipisah ke tabel bagian putaran dengan izin baca sendiri (S1/15). Sebelumnya: Menambah ERD slice T1: titik buku tamu, kunjungan, tanda tangan, dan riwayatnya.`

Kolom, kelas data, dan retensi setiap tabel ada di [katalog model data](katalog/model-data.md), yang dihasilkan dari `spec/data-model.yaml`. Sebagian tabel ini sudah ada di database (lihat [status.md](status.md)). Setiap kolom teks yang diisi lewat SSK menyimpan bentuk baku tanpa karakter tak terlihat ([ALG-013](algoritma.md)).

## 1. ERD

```mermaid
erDiagram
    UNITS ||--o{ AGENDAS : menyelenggarakan
    UNITS ||--o{ OFFICE_HOLDERS : memiliki
    UNITS ||--o{ STAFF_POSITIONS : menempatkan
    UNITS |o--o{ UNITS : membawahi
    UNITS ||--o{ UNIT_SERVICE_AREAS : melayani
    AGENDAS ||--o{ AGENDA_EVENTS : mencatat
    AGENDAS |o--o{ DUTY_ORDERS : mendasari
    UNITS ||--o{ DUTY_ORDERS : membuat
    DUTY_ORDERS ||--|{ DUTY_ORDER_MEMBERS : menugaskan
    DUTY_ORDERS ||--|{ DUTY_ORDER_DESTINATIONS : menuju
    DUTY_ORDERS ||--o{ DUTY_ORDER_COST_LINES : merencanakan
    BUDGET_CODES |o..o{ DUTY_ORDER_COST_LINES : disalin
    DUTY_ORDERS ||--o{ DUTY_ORDER_ROUNDS : diajukan
    DUTY_ORDER_ROUNDS ||--o{ DUTY_ORDER_ROUND_PARTS : memuat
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
    UNITS |o--o{ LOGOS : memiliki
    LOGOS }o..o{ DOCUMENTS : tercetak
```

Diagram menunjukkan 23 tabel slice S1 dengan ST sebagai pusat; putaran memisahkan isi yang diajukan dari draf yang masih dapat berubah. Garis putus-putus berarti hubungan tanpa kunci asing. Baris biaya menyalin kode butirnya, jadi baris lama dan surat yang terbit tidak bergantung pada daftar itu (REQ-079). Surat menyebut id dan sidik jari logonya di cuplikan, dan baris logo tidak pernah dihapus (REQ-080). Logo tanpa unit adalah logo daerah.

### Slice E1: akses mitra

```mermaid
erDiagram
    AGENDAS ||--o{ AGENDA_SHARES : diringkas
    AGENDA_SHARES ||--|{ AGENDA_SHARE_TARGETS : ditujukan
    AGENDA_SHARES ||--o{ SHARE_ACKNOWLEDGEMENTS : diterima
    STAKEHOLDERS ||--o{ SHARE_ACKNOWLEDGEMENTS : menandai
    NEIGHBORHOODS |o--o{ NEIGHBORHOODS : membawahi
    UNITS ||--o{ AGENDA_SHARES : dihubungi
```

Diagram menunjukkan lima tabel E1; satu-satunya penghubung ke data internal adalah agenda yang diringkas.

Target dan akun tidak memiliki kunci asing satu sama lain. Keduanya dipertemukan lewat jalur wilayah (ALG-008), sehingga akun baru langsung melihat jadwal lama yang masih berlaku dan target tidak perlu ditulis ulang saat ketua RT berganti.

### Slice E2: naskah elektronik

```mermaid
erDiagram
    UNITS ||--o{ ISSUANCE_MODES : memakai
    DOCUMENTS ||--o{ SIGNATURE_REQUESTS : ditandatangani
    OFFICE_HOLDERS ||--o{ SIGNATURE_REQUESTS : berwenang
    DOCUMENT_FILES ||--o{ SIGNATURE_REQUESTS : menjadi
    DOCUMENTS ||--o| ARCHIVE_REGISTRATIONS : diarsipkan
```

Diagram menunjukkan tiga tabel E2; semuanya menunjuk ke dokumen dan tidak mengubah tabel S1 selain tiga kolom baru.

Tidak ada kolom untuk OTP, passphrase, atau NIK. Ketiadaannya disengaja dan diperiksa uji.

### Slice T1: buku tamu

```mermaid
erDiagram
    UNITS ||--o{ GUESTBOOK_POINTS : memiliki
    GUESTBOOK_POINTS ||--o{ GUEST_VISITS : mencatat
    UNITS ||--o{ GUEST_VISITS : dikunjungi
    GUEST_VISITS ||--o| GUEST_SIGNATURES : ditandatangani
    GUEST_VISITS ||--o{ GUEST_VISIT_EVENTS : riwayat
```

Diagram menunjukkan empat tabel buku tamu; semuanya berinduk unit SSK dan tidak mengubah tabel slice lain.

Satu-satunya pengecualian dari aturan tanpa kolom rahasia adalah `password_hash` pada titik buku tamu: hash argon2id dari kata sandi bersama yang diucapkan petugas kepada tamu, bukan kata sandi seseorang. Uji memeriksa bahwa hanya tabel itu yang memilikinya.

## 2. Aturan untuk semua tabel

1. Prefix `awcms_ssk_`, kunci `uuid`, dan kolom `tenant_id`.
2. `ENABLE` dan `FORCE ROW LEVEL SECURITY` dengan kebijakan per tenant.
3. Kunci asing antar tabel SSK memakai pasangan `(tenant_id, id)`, sehingga baris tidak dapat menunjuk tenant lain.
4. Peran `awcms_app` hanya mendapat hak yang dibutuhkan. Tabel riwayat, putaran, keputusan, dan nomor tidak mendapat `UPDATE` atau `DELETE` umum.
5. Waktu disimpan UTC. Tanggal perjalanan bertipe `date` dan berarti tanggal WIB.
6. Uang bertipe `numeric(14,2)` dan melintasi API sebagai string.

## 3. Mengapa putaran menyimpan cuplikan

Pegawai pindah, jabatan berubah, dan templat diperbarui. Pejabat menyetujui keadaan pada saat itu, sehingga isi lengkapnya disimpan bersama sidik jarinya. Biayanya: NIP dan angka biaya tersalin. Karena yang membaca ST belum tentu berhak melihat NIP lengkap (REQ-035) atau biaya (REQ-034), putaran menyimpan cuplikan yang tersamar (`nipMasked`, tanpa biaya) dan database menolak cuplikan yang memuat `employeeNumber` atau `costs`; NIP lengkap dan biaya tersimpan di tabel bagian putaran yang hanya terbaca dengan izin biaya atau `ssk.documents.read`, ditulis bersama putarannya dan tidak pernah diubah. Sidik jari tetap sidik jari isi lengkap: ketiga bagian disatukan kembali lalu dihitung. Karena itu tabel putaran, bagian putaran, dan dokumen berkelas S2 dan mengikuti retensi ST.

### Wilayah

Provinsi sampai desa atau kelurahan memakai data wilayah nasional di platform (`awcms_idn_admin_regions`), yang memuat 94 desa dan kelurahan Kotawaringin Barat. RW dan RT tidak ada di sana, sehingga SSK menyimpannya sendiri per desa. Nomor RW dan RT hanya unik di dalam desanya. Desa dapat memekarkan RT; barisnya dinonaktifkan, bukan diganti nomornya, supaya jadwal lama tetap terbaca benar.

## 4. Tabel yang ditolak

| Usulan lama                             | Alasan tidak dibuat                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Tabel pegawai SSK                       | Sudah ada `awcms_hr_employments`; salinan akan menyimpang                                                                 |
| Tabel log SSK                           | Audit memakai `recordAuditEvent`                                                                                          |
| Tabel notifikasi SSK                    | Penanda tugas dihitung langsung dari antrean, jadi tidak dapat basi. Notifikasi perangkat memakai antrean `push_delivery` |
| Tabel khusus untuk setiap jenjang mitra | Tujuh jenjang berbagi aturan yang sama; bedanya hanya panjang jalur                                                       |
| Kolom "terlihat mitra" di agenda        | Satu centang yang salah membuka seluruh agenda; lihat [ADR-SSK-0009](adr/0009-ringkasan-terpisah-untuk-mitra.md)          |
| Kolom total biaya di ST                 | Dapat dihitung; dua sumber angka berarti dua kebenaran                                                                    |

## 5. Data awal

Tidak ada data nyata di repo. Unit, pejabat, dan templat daerah dimasukkan admin lewat layar, atau lewat impor yang dirancang bila jumlahnya membutuhkan. Uji memakai nama seperti "Pegawai Contoh 01".

## Changelog

### 2026-12-24 - v0.3.4

- Kolom teks yang diisi lewat SSK menyimpan bentuk baku menurut ALG-013 (REQ-081, #276). Tidak ada kolom, batasan, atau migrasi baru; aturannya ditegakkan di API.

### 2026-12-23 - v0.3.3

- ERD slice S1: `awcms_ssk_logos` ditambahkan; jumlahnya 23 tabel (REQ-080, #251).

### 2026-12-23 - v0.3.2

- ERD slice S1: `awcms_ssk_budget_codes` ditambahkan; jumlahnya 22 tabel (REQ-079, #260).

### 2026-12-22 - v0.3.1

- ERD slice S1: tabel bagian putaran (`awcms_ssk_duty_order_round_parts`, S1/15) ditambahkan; diagram sebelumnya memuat 20 dari 21 tabel.

### 2026-12-18 - v0.3.0

- Bagian 3: cuplikan putaran tersamar dan bagian putaran terpisah (S1/15).
- Kalimat pembuka tidak lagi menyatakan bahwa belum ada tabel di database.

### 2026-12-15 - v0.2.0

- ERD slice T1 buku tamu.

### 2026-12-15 - v0.1.0

- Versi awal.
