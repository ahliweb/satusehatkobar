# Matriks akses

> Dihasilkan dari `docs/ssk/spec/access.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

## Cakupan

| Cakupan | Di matriks | Arti |
| --- | --- | --- |
| Milik sendiri | `milik` | pembuat atau pelaksana catatan itu |
| Unit | `unit` | unit penugasan pengguna dan unit di bawahnya dalam lembaga yang sama |
| Unit dan unit yang dipimpin | `unit_and_headed` | cakupan Unit, ditambah setiap unit yang jabatan kepalanya sedang dipegang pengguna di register pejabat (definitif, Plt, atau Plh), selama masa jabatannya dan tanpa unit di bawahnya (ALG-007 butir 7, OD-31) |
| Langkah aktif | `langkah` | pengguna memegang jabatan langkah yang sedang aktif atau pernah memutuskannya |
| Lembaga | `lembaga` | seluruh unit dalam lembaga pengguna: dinas, atau satu UPTD/puskesmas |
| Semua unit | `semua` | seluruh unit dalam tenant |
| Dituju | `dituju` | kunjungan tamu yang menyebut pengguna sebagai pegawai yang dituju |
| Titik QR | `titik` | hanya titik buku tamu pada kode QR yang dipindai, dan hanya kunjungan yang dibuat oleh sesi tamu itu |
| Wilayah | `wilayah` | hanya ringkasan yang dibagikan ke wilayah akun, wilayah di atasnya, atau di bawahnya; dibatasi lagi oleh jenjang di spec/organization.yaml |

## Peran

| Peran | Catatan |
| --- | --- |
| Pegawai | Peran dasar setiap akun pegawai. |
| Pejabat | Memberi hak membuka antrean. Hak memutuskan tetap dari register pejabat, bukan dari peran ini. |
| Keuangan | Melihat biaya dalam lembaganya. Memutuskan langkah keuangan memerlukan jabatan verifikator dan peran pejabat. |
| Operator surat | Menerbitkan dan mengunggah dokumen. Tidak melihat angka biaya di layar ST. |
| Admin lembaga | Unit, pejabat, alur, dan templat lembaganya. Tidak memutuskan ST. |
| Auditor | Hanya baca, wajib bertanggal akhir. |
| Petugas buku tamu | Resepsionis, satpam, atau petugas tata usaha yang menerima tamu di titik unitnya. Boleh dirangkap dengan peran pegawai. |
| Tamu lewat QR | Bukan akun. Sesi singkat dari kode QR satu titik, dengan kata sandi titik bila diaktifkan. Tidak pernah digabung dengan peran lain. |
| Mitra wilayah | Pihak luar dari pusat sampai RT. Tidak pernah digabung dengan peran lain dan hanya mengenal layar mitra. Wajib bertanggal akhir. |

## Izin per peran

Sel berisi cakupan terluas. Tanda - berarti ditolak. Bintang berarti perlu verifikasi ulang (step-up). Tanda † berarti hanya dapat dipakai akun yang sudah mendaftarkan faktor kedua (OD-11).

| Izin | Pegawai | Pejabat | Keuangan | Operator surat | Admin lembaga | Auditor | Petugas buku tamu | Tamu lewat QR | Mitra wilayah |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ssk.agendas.read` | unit | unit_and_headed | unit | lembaga | lembaga | semua | - | - | - |
| `ssk.agendas.create` | unit | - | - | - | - | - | - | - | - |
| `ssk.agendas.update` | milik | - | - | - | - | - | - | - | - |
| `ssk.agendas.approve` † | - | unit_and_headed | - | - | - | - | - | - | - |
| `ssk.agendas.cancel` | milik | unit_and_headed | - | - | - | - | - | - | - |
| `ssk.duty_orders.read` | milik | langkah | lembaga | lembaga | lembaga | semua | - | - | - |
| `ssk.duty_orders.create` | unit | - | - | - | - | - | - | - | - |
| `ssk.duty_orders.update` | milik | - | - | - | - | - | - | - | - |
| `ssk.duty_orders.cancel` | milik | - | - | - | - | - | - | - | - |
| `ssk.duty_costs.read` | milik | langkah | lembaga | - | - | semua | - | - | - |
| `ssk.duty_costs.update` | milik | - | - | - | - | - | - | - | - |
| `ssk.duty_submissions.create` | milik | - | - | - | - | - | - | - | - |
| `ssk.duty_decisions.approve` † | - | langkah | - | - | - | - | - | - | - |
| `ssk.duty_decisions.reject` † | - | langkah | - | - | - | - | - | - | - |
| `ssk.documents.read` | milik | langkah | - | lembaga | - | semua | - | - | - |
| `ssk.documents.publish` | - | - | - | lembaga | - | - | - | - | - |
| `ssk.documents.update` | - | - | - | lembaga | - | - | - | - | - |
| `ssk.documents.revoke` * † | - | langkah | - | - | - | - | - | - | - |
| `ssk.units.read` | lembaga | lembaga | lembaga | lembaga | lembaga | semua | - | - | - |
| `ssk.units.manage` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.office_holders.read` | - | lembaga | - | lembaga | lembaga | semua | - | - | - |
| `ssk.office_holders.assign` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.office_holders.revoke` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.approval_policies.read` | lembaga | lembaga | - | - | lembaga | semua | - | - | - |
| `ssk.approval_policies.configure` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.approval_policies.publish` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.document_templates.read` | - | - | - | lembaga | lembaga | semua | - | - | - |
| `ssk.document_templates.configure` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.document_templates.publish` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.budget_codes.read` | lembaga | lembaga | lembaga | - | lembaga | semua | - | - | - |
| `ssk.budget_codes.manage` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.agenda_shares.read` | unit | unit | - | - | lembaga | semua | - | - | - |
| `ssk.agenda_shares.publish` † | - | unit | - | - | - | - | - | - | - |
| `ssk.agenda_shares.revoke` † | - | unit | - | - | - | - | - | - | - |
| `ssk.neighborhoods.read` | lembaga | lembaga | - | - | lembaga | semua | - | - | - |
| `ssk.neighborhoods.manage` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.stakeholders.read` | - | - | - | - | lembaga | semua | - | - | - |
| `ssk.stakeholders.assign` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.stakeholders.revoke` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.regional_schedules.read` | - | - | - | - | - | - | - | - | wilayah |
| `ssk.regional_summaries.read` | - | - | - | - | - | - | - | - | wilayah |
| `ssk.share_acknowledgements.create` | - | - | - | - | - | - | - | - | wilayah |
| `ssk.signatures.read` | milik | langkah | - | lembaga | - | semua | - | - | - |
| `ssk.signatures.create` † | - | langkah | - | - | - | - | - | - | - |
| `ssk.archive_registrations.read` | - | - | - | lembaga | lembaga | semua | - | - | - |
| `ssk.archive_registrations.create` | - | - | - | lembaga | - | - | - | - | - |
| `ssk.archive_registrations.update` | - | - | - | lembaga | - | - | - | - | - |
| `ssk.issuance_modes.read` | - | lembaga | - | lembaga | lembaga | semua | - | - | - |
| `ssk.issuance_modes.configure` † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.issuance_modes.publish` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.guestbook_points.read` | - | unit | - | - | lembaga | semua | unit | - | - |
| `ssk.guestbook_points.configure` * † | - | - | - | - | lembaga | - | - | - | - |
| `ssk.guest_visits.read` | dituju | unit | - | - | lembaga | semua | unit | - | - |
| `ssk.guest_visits.create` | - | - | - | - | - | - | unit | - | - |
| `ssk.guest_visits.update` | - | - | - | - | - | - | unit | - | - |
| `ssk.guest_visits.cancel` | - | - | - | - | - | - | unit | - | - |
| `ssk.guest_contacts.read` | - | - | - | - | - | semua | unit | - | - |
| `ssk.guest_photos.read` | dituju | - | - | - | - | semua | unit | - | - |
| `ssk.guest_reports.read` | - | unit | - | - | lembaga | semua | unit | - | - |
| `ssk.guest_reports.export` * | - | - | - | - | lembaga | - | unit | - | - |
| `ssk.guest_forms.read` | - | - | - | - | - | - | - | titik | - |
| `ssk.guest_sessions.create` | - | - | - | - | - | - | - | titik | - |
| `ssk.guest_self_visits.create` | - | - | - | - | - | - | - | titik | - |
| `ssk.guest_self_visits.update` | - | - | - | - | - | - | - | titik | - |

## Pemisahan tugas

| ID | Aturan |
| --- | --- |
| SOD-01 | Pembuat ST tidak memutuskan ST itu. |
| SOD-02 | Pelaksana ST tidak memutuskan ST itu. |
| SOD-03 | Satu orang paling banyak satu keputusan per putaran. |
| SOD-04 | Pemberi keputusan tidak menerbitkan dokumen ST itu. |
| SOD-05 | Penyusun draf alur tidak menerbitkannya. |
| SOD-06 | Penyusun draf templat tidak menerbitkannya. |
| SOD-07 | Pembuat agenda tidak mengonfirmasinya. |
| SOD-08 | Akun mitra tidak boleh memiliki peran internal apa pun. |
| SOD-09 | Penyusun draf jalur naskah tidak memberlakukannya. |
| SOD-10 | Sesi tamu tidak membawa peran internal dan tidak pernah membaca isian tamu lain. |
| SOD-11 | Pengatur titik, kata sandi, dan QR bukan petugas yang mencatat tamu di titik itu. |
