# Matriks akses

> Dihasilkan dari `docs/ssk/spec/access.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

## Cakupan

| Cakupan | Arti |
| --- | --- |
| Milik sendiri | pembuat atau pelaksana catatan itu |
| Unit | unit penugasan pengguna dan unit di bawahnya dalam lembaga yang sama |
| Langkah aktif | pengguna memegang jabatan langkah yang sedang aktif atau pernah memutuskannya |
| Lembaga | seluruh unit dalam lembaga pengguna: dinas, atau satu UPTD/puskesmas |
| Semua unit | seluruh unit dalam tenant |
| Wilayah | hanya ringkasan yang dibagikan ke wilayah akun, wilayah di atasnya, atau di bawahnya; dibatasi lagi oleh jenjang di spec/organization.yaml |

## Peran

| Peran | Catatan |
| --- | --- |
| Pegawai | Peran dasar setiap akun pegawai. |
| Pejabat | Memberi hak membuka antrean. Hak memutuskan tetap dari register pejabat, bukan dari peran ini. |
| Keuangan | Melihat biaya dalam lembaganya. Memutuskan langkah keuangan memerlukan jabatan verifikator dan peran pejabat. |
| Operator surat | Menerbitkan dan mengunggah dokumen. Tidak melihat angka biaya di layar ST. |
| Admin lembaga | Unit, pejabat, alur, dan templat lembaganya. Tidak memutuskan ST. |
| Auditor | Hanya baca, wajib bertanggal akhir. |
| Mitra wilayah | Pihak luar dari pusat sampai RT. Tidak pernah digabung dengan peran lain dan hanya mengenal layar mitra. Wajib bertanggal akhir. |

## Izin per peran

Sel berisi cakupan terluas. Tanda - berarti ditolak. Bintang berarti perlu verifikasi ulang (step-up).

| Izin | Pegawai | Pejabat | Keuangan | Operator surat | Admin lembaga | Auditor | Mitra wilayah |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ssk.agendas.read` | unit | unit | unit | lembaga | lembaga | semua | - |
| `ssk.agendas.create` | unit | - | - | - | - | - | - |
| `ssk.agendas.update` | milik | - | - | - | - | - | - |
| `ssk.agendas.approve` | - | unit | - | - | - | - | - |
| `ssk.agendas.cancel` | milik | unit | - | - | - | - | - |
| `ssk.duty_orders.read` | milik | langkah | lembaga | lembaga | lembaga | semua | - |
| `ssk.duty_orders.create` | unit | - | - | - | - | - | - |
| `ssk.duty_orders.update` | milik | - | - | - | - | - | - |
| `ssk.duty_orders.cancel` | milik | - | - | - | - | - | - |
| `ssk.duty_costs.read` | milik | langkah | lembaga | - | - | semua | - |
| `ssk.duty_costs.update` | milik | - | - | - | - | - | - |
| `ssk.duty_submissions.create` | milik | - | - | - | - | - | - |
| `ssk.duty_decisions.approve` | - | langkah | - | - | - | - | - |
| `ssk.duty_decisions.reject` | - | langkah | - | - | - | - | - |
| `ssk.documents.read` | milik | langkah | - | lembaga | - | semua | - |
| `ssk.documents.publish` | - | - | - | lembaga | - | - | - |
| `ssk.documents.update` | - | - | - | lembaga | - | - | - |
| `ssk.documents.revoke` * | - | langkah | - | - | - | - | - |
| `ssk.units.read` | lembaga | lembaga | lembaga | lembaga | lembaga | semua | - |
| `ssk.units.manage` | - | - | - | - | lembaga | - | - |
| `ssk.office_holders.read` | - | lembaga | - | lembaga | lembaga | semua | - |
| `ssk.office_holders.assign` * | - | - | - | - | lembaga | - | - |
| `ssk.office_holders.revoke` * | - | - | - | - | lembaga | - | - |
| `ssk.approval_policies.read` | lembaga | lembaga | - | - | lembaga | semua | - |
| `ssk.approval_policies.configure` | - | - | - | - | lembaga | - | - |
| `ssk.approval_policies.publish` * | - | - | - | - | lembaga | - | - |
| `ssk.document_templates.read` | - | - | - | lembaga | lembaga | semua | - |
| `ssk.document_templates.configure` | - | - | - | - | lembaga | - | - |
| `ssk.document_templates.publish` * | - | - | - | - | lembaga | - | - |
| `ssk.agenda_shares.read` | unit | unit | - | - | lembaga | semua | - |
| `ssk.agenda_shares.publish` | - | unit | - | - | - | - | - |
| `ssk.agenda_shares.revoke` | - | unit | - | - | - | - | - |
| `ssk.neighborhoods.read` | lembaga | lembaga | - | - | lembaga | semua | - |
| `ssk.neighborhoods.manage` | - | - | - | - | lembaga | - | - |
| `ssk.stakeholders.read` | - | - | - | - | lembaga | semua | - |
| `ssk.stakeholders.assign` * | - | - | - | - | lembaga | - | - |
| `ssk.stakeholders.revoke` | - | - | - | - | lembaga | - | - |
| `ssk.regional_schedules.read` | - | - | - | - | - | - | wilayah |
| `ssk.regional_summaries.read` | - | - | - | - | - | - | wilayah |
| `ssk.share_acknowledgements.create` | - | - | - | - | - | - | wilayah |
| `ssk.signatures.read` | milik | langkah | - | lembaga | - | semua | - |
| `ssk.signatures.create` | - | langkah | - | - | - | - | - |
| `ssk.archive_registrations.read` | - | - | - | lembaga | lembaga | semua | - |
| `ssk.archive_registrations.create` | - | - | - | lembaga | - | - | - |
| `ssk.archive_registrations.update` | - | - | - | lembaga | - | - | - |
| `ssk.issuance_modes.read` | - | lembaga | - | lembaga | lembaga | semua | - |
| `ssk.issuance_modes.configure` | - | - | - | - | lembaga | - | - |
| `ssk.issuance_modes.publish` * | - | - | - | - | lembaga | - | - |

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
