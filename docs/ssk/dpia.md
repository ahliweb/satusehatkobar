# Penilaian dampak pelindungan data

## Metadata

- Version: `v0.3.4`
- Last updated: `2026-12-22`
- Changeset: `Bagian 2, 4, 5, dan 6: pangkat, jabatan, dan tingkat biaya pegawai dicatat admin lembaga (REQ-078, #249). Sebelumnya: PRC-001: faktor kedua wajib ditegakkan kode (OD-11, REQ-077). Sebelumnya: Bagian 3: dasar pemrosesan dicatat sebagai keputusan pemilik (OD-10). PRC-001: MFA wajib belum ditegakkan kode. Sebelumnya: DPIA-001: folder ekspor keluar sebagai keluaran kedua, dengan retensi 30 hari dan risiko R10 (ADR-SSK-0016). Sebelumnya: DPIA-003: foto tamu wajib di kedua saluran (keputusan pemilik 17 Desember 2026, OD-23 bagian foto): inventaris, tujuan, akses, retensi lebih awal, risiko, akibat penolakan, status foto wajah menurut UU 27/2022, dan poin terbuka. Sebelumnya: DPIA-003 buku tamu dan register PRC-002; Pengendali dan PPDP menurut OD-10 (#152).`

Dua pemrosesan dinilai terpisah karena subjeknya berbeda: pegawai (bagian 1 sampai 10) dan perangkat wilayah (bagian 11).

**DPIA-001: penugasan dan perjalanan dinas pegawai**

| Isian | Nilai |
| --- | --- |
| Pemrosesan | Pengelolaan agenda, Surat Tugas, SPD, dan persetujuannya |
| Pengendali | Dinas Kesehatan (OD-10) |
| Prosesor | Pengelola infrastruktur dan penyimpanan (belum ditetapkan) |
| Pejabat Pelindungan Data Pribadi | Ditunjuk kepala dinas (OD-10); penunjukan belum dilakukan |
| Terkait | REQ-033 sampai REQ-036, THR-001, THR-002, THR-012, PRC-001 |
| Keadaan | Draf. Belum disetujui siapa pun |

## 1. Tujuan

Data dipakai untuk menugaskan pegawai, memeriksa kewajaran penugasan dan biaya, menerbitkan surat resmi, dan mempertanggungjawabkan keputusan. Penilaian kinerja individu dan pelacakan lokasi **bukan** tujuan. Memakai data ini untuk tujuan itu memerlukan DPIA baru.

## 2. Data dan subjeknya

| Data | Kelas | Subjek | Tempat |
| --- | --- | --- | --- |
| Nama, NIP, pangkat, jabatan | Pribadi umum (S2) | Pegawai pelaksana | modul kepegawaian; cuplikan putaran dan dokumen |
| Pangkat, jabatan, dan tingkat biaya, bertanggal | Pribadi umum (S2) | Pegawai setiap unit | `awcms_ssk_staff_positions` |
| Tanggal dan tujuan perjalanan | Pribadi umum (S2) | Pegawai pelaksana | `awcms_ssk_duty_order_destinations` |
| Rincian biaya per orang | Pribadi umum (S2) | Pegawai pelaksana | `awcms_ssk_duty_order_cost_lines` |
| Keputusan dan alasannya | Pribadi umum (S2) | Pejabat | `awcms_ssk_approval_decisions` |
| Pindaian tanda tangan | Pribadi umum (S2) | Pejabat, pelaksana | penyimpanan objek privat |

Tidak ada data pribadi spesifik (S3) yang dirancang. Data pasien dilarang. Isian teks bebas tetap dapat disalahgunakan, sehingga formulir memberi petunjuk dan pejabat unit memeriksanya.

## 3. Dasar pemrosesan

Keputusan pemilik (OD-10, 15 Desember 2026): pelaksanaan tugas dan kewenangan pengendali menurut peraturan perundang-undangan. Persetujuan pegawai **tidak** dipakai sebagai dasar, karena hubungan kerja membuat penolakan sulit dilakukan secara bebas. Pemeriksaan bagian hukum, penunjukan pejabat pelindungan data, dan persetujuan DPIA-001 tetap tindakan kepala dinas dan bagian hukum; belum ada.

## 4. Aliran dan penerima

```mermaid
flowchart LR
    HR[Modul kepegawaian] -->|nama, NIP, jabatan| ST[ST dan putaran]
    AL[Admin lembaga] -->|pangkat, jabatan, tingkat biaya| ST
    ST -->|isi lengkap| A[Penyetuju langkah]
    ST -->|isi tanpa angka biaya| O[Operator surat]
    ST -->|baca saja| U[Auditor]
    ST --> D[Dokumen dan pindaian]
    D --> X[Cetakan kertas]
    ST -->|biaya dan NIP lengkap| K[Folder ekspor keluar]
    D --> K
```

Diagram menunjukkan bahwa data berhenti di dalam lembaga. Dua hal keluar dari sistem: cetakan kertas, dan folder ekspor keluar ([ADR-SSK-0016](adr/0016-ekspor-keluar-memuat-biaya-dan-nip.md)). Folder itu dibuat admin sistem yang ditunjuk dan disimpan di volume terenkripsi offline milik instansi.

Tidak ada pengiriman ke pihak ketiga atau ke luar negeri pada S1. Slice E2 mengubahnya; lihat bagian 12. Lokasi server dan penyimpanan belum dipilih dan harus dicatat di sini sebelum pilot.

## 5. Retensi

Angka berikut usulan dari konsep lama, menunggu jadwal retensi arsip resmi (OD-09).

| Data | Usulan | Setelahnya |
| --- | --- | --- |
| ST, putaran, keputusan, dokumen, pindaian | 5 tahun aktif dan 5 tahun inaktif | Dinilai kembali menurut jadwal resmi |
| Agenda | 2 tahun aktif dan 3 tahun inaktif | Dinilai kembali |
| Buku nomor | Selama dokumen terlama di dalamnya | Mengikuti dokumen |
| Pangkat, jabatan, dan tingkat biaya bertanggal | (ditetapkan pemilik; belum ditetapkan) | Mengikuti OD-09 |
| Folder ekspor keluar | 30 hari (ditetapkan pemilik 22 Desember 2026) | Dimusnahkan, kecuali jadwal retensi arsip instansi lebih panjang (belum diperiksa) |

Penghapusan otomatis **tidak** dinyalakan sampai OD-09 selesai. Menghapus arsip negara sebelum waktunya lebih sulit dipulihkan daripada menyimpannya sedikit lebih lama.

## 6. Hak subjek data

| Hak | Jalur |
| --- | --- |
| Akses | Pegawai melihat setiap ST yang memuat dirinya (REQ-013). Salinan lengkap lewat fitur hak subjek data modul `data_lifecycle` |
| Koreksi | Data kepegawaian dikoreksi di modul kepegawaian. Pangkat, jabatan, dan tingkat biaya dikoreksi admin lembaga dengan isian baru; isian yang salah dibatalkan dan tetap tersimpan (REQ-078). Dokumen terbit tidak diubah, melainkan dicabut dan diterbitkan ulang |
| Penghapusan | Dibatasi kewajiban kearsipan. Permohonan dicatat dan dijawab tertulis (SOP-004) |
| Keberatan | Disampaikan ke pengendali (SOP-004) |

## 7. Risiko terhadap pegawai

| ID | Risiko | Kemungkinan | Dampak | Mitigasi | Sisa |
| --- | --- | --- | --- | --- | --- |
| R1 | Rekan melihat biaya perjalanan orang lain | Sedang | Sedang | Izin biaya terpisah, cakupan langkah | Rendah |
| R2 | NIP dikumpulkan dari hasil pencarian | Sedang | Sedang | Samaran, batas halaman, audit | Rendah |
| R3 | Pola perjalanan dipakai menilai individu | Rendah | Tinggi | Tujuan dibatasi, tidak ada peringkat individu | Sedang |
| R4 | Pindaian tanda tangan disalahgunakan | Rendah | Tinggi | Penyimpanan privat, unduhan diaudit | Sedang |
| R5 | Data pasien ditulis di uraian tugas | Sedang | Tinggi | Petunjuk isian, tinjauan pejabat unit, pencabutan | Sedang |
| R10 | Folder ekspor keluar, dengan biaya dan NIP lengkap semua pegawai, dibaca orang yang tidak berhak | Rendah | Tinggi | Volume terenkripsi offline, operator ditunjuk dan tercatat di audit, login peran hanya selama ekspor, musnah setelah 30 hari | Sedang |

## 8. Privasi sejak desain

| Kewajiban | Mendarat di |
| --- | --- |
| Samaran NIP | layar UI-05; operasi `sskStaffSearch` |
| Biaya terpisah | operasi `sskDutyCostsGet` |
| Retensi per tabel | [katalog model data](katalog/model-data.md) |
| Tanpa data pribadi di peristiwa dan log | `kontrak/asyncapi.yaml`, REQ-036 |
| Data contoh sintetis | gerbang `bun run audit:data-pribadi` |

## 9. Register pemrosesan

| Isian | Nilai |
| --- | --- |
| ID | PRC-001 |
| Kegiatan | Penugasan dan perjalanan dinas pegawai |
| Kategori subjek | Pegawai ASN dan non-ASN, pejabat |
| Penerima | Pejabat penyetuju, keuangan, penerbit SPD, operator surat, auditor, penanggung jawab ekspor keluar. Pada slice E2 juga SRIKANDI (bagian 12) |
| Transfer luar negeri | Tidak ada menurut rancangan; diperiksa lagi saat memilih penyimpanan |
| Pengamanan | RLS, samaran, audit, faktor kedua wajib bagi pejabat dan admin lembaga pada izin yang hanya mereka pegang (OD-11, REQ-077; operator surat tidak), enkripsi saat transit |

## 10. Bila terjadi kebocoran

Pengendali wajib memberi tahu subjek data dan lembaga berwenang paling lambat 3 x 24 jam menurut UU 27/2022. Prosedur fondasi ada di runbook insiden `apps/cms`; daftar kontak daerah belum ditetapkan (OD-10).

## 11. DPIA-002: akses mitra wilayah (slice E1)

| Isian | Nilai |
| --- | --- |
| Pemrosesan | Memberi jadwal dan rekap kegiatan kepada pemangku kepentingan dari pusat sampai RT |
| Terkait | REQ-041 sampai REQ-048, THR-014 sampai THR-018, PRC-002 |
| Keadaan | Draf. Belum disetujui siapa pun |

### Subjek dan datanya

| Subjek | Data | Kelas | Alasan |
| --- | --- | --- | --- |
| Pemegang akun mitra | Nama, e-mail, jabatan, wilayah, masa jabatan, dasar penunjukan | Pribadi umum (S2) | Memastikan yang membaca memang berwenang |
| Pemegang akun mitra | Waktu tanda terima | Pribadi umum (S2) | Memastikan jadwal sampai |
| Warga wilayah tujuan | **Tidak ada data yang dirancang** | - | Ringkasan tidak boleh menunjuk warga |
| Pegawai dinas | **Tidak ada yang keluar** | - | Penerima menghubungi unit, bukan orang |

Ketua RT dan RW adalah warga, bukan pegawai. Nomor induk kependudukan, alamat, dan telepon pribadinya **tidak** dikumpulkan.

### Risiko

| ID | Risiko | Kemungkinan | Dampak | Mitigasi | Sisa |
| --- | --- | --- | --- | --- | --- |
| R6 | Warga tertebak sakit dari jadwal di satu RT | Sedang | Tinggi | Judul luar ditulis terpisah, pernyataan wajib, peringatan target sempit | Sedang |
| R7 | Akun dipakai setelah masa jabatan | Sedang | Rendah | Tanggal akhir wajib, konfirmasi berkala | Rendah |
| R8 | Ketua RT merasa wajib memakai aplikasi | Sedang | Rendah | Surat dan telepon tetap berlaku; akun bersifat pilihan | Rendah |
| R9 | Tanda terima dipakai menilai kinerja ketua RT | Rendah | Sedang | Tidak ada peringkat; tujuan dibatasi di sini | Rendah |

### Pokok lain

- **Dasar pemrosesan, usulan:** pelaksanaan kewenangan pengendali untuk akun perangkat pemerintah. Untuk ketua RT dan RW perlu pendapat bagian hukum, karena mereka bukan bawahan dinas (OD-13).
- **Retensi, usulan:** selama masa akses, lalu dua tahun untuk kebutuhan audit (OD-09).
- **Hak subjek:** jalur yang sama dengan bagian 6. Menghentikan akun atas permintaan pemiliknya tidak memerlukan alasan.
- **Akses pusat dan provinsi:** hanya jumlah, sehingga tidak ada data pribadi yang berpindah.

| Register | Nilai |
| --- | --- |
| ID | PRC-002 |
| Kegiatan | Akses mitra wilayah |
| Kategori subjek | Perangkat pemerintah luar dinas, ketua RW, ketua RT |
| Penerima | Admin lembaga, auditor, unit yang membagikan (jabatan dan wilayah saja) |
| Transfer luar negeri | Tidak ada menurut rancangan |

## 12. Tambahan slice E2: BSrE dan SRIKANDI

| Yang berpindah | Ke mana | Isi |
| --- | --- | --- |
| Permintaan tanda tangan | Esign Client Service di jaringan daerah | PDF ST, e-mail dinas pejabat, OTP |
| Hash dokumen | BSrE | Tidak memuat data pribadi |
| Naskah | SRIKANDI, dikelola ANRI | ST lengkap dengan nama dan NIP pelaksana |
| Keaslian | Siapa pun yang memegang kodenya | Jenis, nomor, tanggal, jabatan, keadaan |

- **NIK tidak dikumpulkan.** BSrE menerima e-mail sebagai pengganti.
- **Nama pejabat pada sertifikat** disimpan sebagai bukti, mengikuti retensi ST.
- **SRIKANDI menerima data pribadi pegawai.** Ini pengungkapan antar lembaga pemerintah yang perlu dasar dan dicatat di PRC-001 sebelum jalurnya dinyalakan (OD-10).
- **Lokasi** Esign Client Service dan SRIKANDI dicatat di sini setelah dipastikan.

## 13. DPIA-003: buku tamu (slice T1)

Berlaku untuk [buku tamu](buku-tamu.md). Subjeknya orang di luar dinas, jadi risikonya lain dari DPIA-001.

### Subjek dan datanya

| Data | Kelas | Untuk apa | Siapa melihat |
| --- | --- | --- | --- |
| Nama tamu, jabatan | S2 | Catatan siapa yang datang | Petugas, pejabat unit, admin, auditor, pegawai yang dituju |
| Instansi atau asal | S1 | Catatan dan rekap | Sama dengan di atas |
| Nomor HP atau WA | S2 | Menghubungi tamu bila perlu tentang kunjungan itu | Utuh: petugas dan auditor, tercatat di jejak audit. Lainnya: disamarkan |
| Keperluan | S2 | Catatan dan rekap per jenis | Petugas, pejabat unit, admin, auditor, pegawai yang dituju |
| Tanda tangan | S2 | Bukti kehadiran, pengganti tanda tangan di buku kertas | Petugas dan auditor |
| Foto tamu | S2; dapat menjadi S3 bila diproses untuk identifikasi unik (lihat di bawah) | Catatan visual siapa yang datang pada kunjungan itu, pengganti pengenalan wajah petugas di buku kertas | Petugas, auditor, dan pegawai yang dituju; tidak pejabat unit atau admin; setiap pembukaan tercatat di jejak audit |
| Jenis identitas | S1 | Hanya bila titik menanyakannya; nomornya tidak pernah | Petugas |

Tidak dikumpulkan: NIK atau nomor identitas lain, lokasi ponsel, dan alamat rumah. Foto tamu **dikumpulkan** dan wajib sejak keputusan pemilik 17 Desember 2026 (sebelumnya usulannya tidak dipakai).

### Foto tamu

- **Siapa memotret dan kapan.** Di saluran petugas, petugas memotret tamu di meja. Di saluran QR, tamu memotret dirinya dengan ponselnya sendiri. Foto wajib di setiap kunjungan dan tidak dapat dilewati.
- **Penyimpanan.** Berkas privat di `awcms_ssk_guest_photos`, terpisah dari baris kunjungan, dengan alamat unduh berumur singkat. Foto tidak pernah masuk daftar, rekap, cetakan bawaan, ekspor, pemberitahuan, log, atau isi peristiwa.
- **Retensi.** Foto dihapus lebih dulu daripada nomor HP dan tanda tangan, yang dihapus lebih dulu daripada baris kunjungan. Jumlah harinya (ditetapkan pemilik; belum ditetapkan), mengikuti OD-22 dan OD-09. Selama belum ditetapkan, penghapusan otomatis mati.
- **Status menurut UU 27/2022.** Foto wajah dapat menjadi data pribadi yang bersifat spesifik (data biometrik) bila diproses untuk identifikasi unik seseorang. **SSK tidak melakukan pengenalan atau pencocokan wajah**, tidak menyimpan templat atau vektor wajah, dan tidak menyambungkan foto ke sistem lain; foto hanya dilihat orang yang berhak. Pernyataan ini belum diperiksa bagian hukum. Bila bagian hukum menilai foto wajah tetap data spesifik, kelas data tabel foto naik ke S3 dan dasar pemrosesan serta pengamanannya ditinjau ulang sebelum Gerbang 9 slice T1.
- **Akibat penolakan.** Tamu yang menolak difoto tidak dapat dicatat di SSK, dan tamu QR yang tidak memberi akses kamera tidak dapat mengirim formulir. Pemilik sudah mengetahui akibat ini. Jalur pengganti bagi tamu yang menolak (misalnya buku kertas tetap tersedia di meja) **belum diputuskan**.

### Dasar dan pemberitahuan

- **Dasar pemrosesan** pelaksanaan tugas dan kewenangan dinas menurut UU 27/2022 Pasal 20 ayat (2), dengan Dinas Kesehatan sebagai pengendali dan pemberitahuan privasi yang wajib dibaca dan disetujui di formulir (OD-21, keputusan pemilik 17 Desember 2026). Isi pemberitahuan privasi belum diperiksa bagian hukum.
- **Pemberitahuan privasi** menyebut pengendali, tujuan, apa yang dicatat, siapa yang melihat, lama penyimpanan, dan cara meminta perbaikan atau penghapusan. Versinya disimpan bersama setiap kunjungan.

### Risiko

| Risiko | Kemungkinan | Dampak | Pengendalian |
| --- | --- | --- | --- |
| Nomor HP tamu disalin dari daftar untuk keperluan lain | Sedang | Sedang | Samaran di server; nomor utuh hanya lewat operasi kontak yang tercatat; ekspor dengan kontak perlu izin dan verifikasi ulang |
| Foto poster QR disebar, lalu isian palsu masuk | Sedang | Rendah | Kata sandi titik, jam pengisian, Ganti QR, batal beralasan (THR-024) |
| Tanda tangan dipakai untuk memalsukan dokumen | Rendah | Tinggi | Bucket privat, alamat berumur singkat, tidak ada di cetakan tanpa izin kontak (THR-026) |
| Tamu yang tidak mau mencantumkan nomor HP tidak dapat dicatat | Sedang | Rendah | Nomor HP wajib (OD-21). Pemberitahuan privasi menjelaskan alasan dan pemakaiannya; jalur bagi tamu yang menolak belum ditetapkan, sama dengan tamu yang menolak difoto |
| Foto tamu disebarkan atau dipakai di luar tujuan, termasuk pengenalan wajah | Rendah | Tinggi | Hanya tiga peran yang dapat membuka, pembukaan tercatat, bucket privat, tidak ada templat wajah, dihapus lebih dulu (THR-028) |
| Foto orang lain ikut terpotret, termasuk anak di bawah umur atau pendamping | Sedang | Sedang | Petugas diminta memotret tamu saja; pemberitahuan privasi menyebutnya; foto yang salah orang berarti kunjungan dibatalkan dan dicatat ulang (THR-028) |
| Tamu yang menolak difoto atau tidak punya kamera tidak dapat dicatat | Sedang | Sedang | Tidak ada pengendalian teknis; jalur pengganti belum diputuskan (poin terbuka di atas) |

### Hak subjek data

Tamu meminta perbaikan atau penghapusan lewat petugas atau kontak pengendali di pemberitahuan privasi. Koreksi dicatat dengan nilai lama (REQ-073). Foto tidak dikoreksi: foto yang salah orang berarti kunjungan dibatalkan dan dicatat ulang. Penghapusan sebelum masa retensi, termasuk foto, ditangani manual oleh admin dengan alasan, sampai OD-22 diputuskan.

### Poin terbuka untuk pemilik dan bagian hukum

- Apakah foto wajah tamu tergolong data pribadi spesifik menurut UU 27/2022, mengingat SSK tidak melakukan pengenalan wajah (DPIA-003, status foto).
- Jalur pengganti bagi tamu yang menolak difoto atau tidak punya kamera: tanpa jalur pengganti, mereka tidak tercatat di SSK. Contoh yang mungkin: buku kertas tetap disediakan. Belum diputuskan.
- Jumlah hari penyimpanan foto, nomor HP, tanda tangan, dan baris kunjungan (OD-22, OD-09).
- Isi pemberitahuan privasi yang menyebut foto, siapa yang melihatnya, dan lama penyimpanannya (OD-21).

### Register

| Isian | Nilai |
| --- | --- |
| ID | PRC-002 |
| Kegiatan | Pencatatan tamu di unit dinas kesehatan |
| Kategori subjek | Tamu dari instansi lain, mitra, dan masyarakat (termasuk anak di bawah umur yang mendampingi) |
| Penerima | Petugas buku tamu, pegawai yang dituju, pejabat unit, admin lembaga, auditor |
| Transfer luar negeri | Tidak ada menurut rancangan |
| Pengamanan | RLS, samaran nomor HP, berkas tanda tangan dan foto privat, audit pembukaan kontak dan foto, batas laju di rute tamu |

## Changelog

### 2026-12-22 - v0.3.4

- DPIA-001: pangkat, jabatan, dan tingkat biaya bertanggal menjadi baris data sendiri, dengan aliran dari admin lembaga, retensi yang belum ditetapkan (OD-09), dan jalur koreksinya (REQ-078, #249).

### 2026-12-22 - v0.3.3

- PRC-001: pengamanan faktor kedua bagi pejabat dan admin lembaga ditegakkan kode pada izin yang hanya mereka pegang (REQ-077).

### 2026-12-22 - v0.3.2

- Bagian 3: dasar pemrosesan tidak lagi berlabel usulan; pemilik memutuskannya 15 Desember 2026 (OD-10). Pemeriksaan bagian hukum tetap belum ada.
- PRC-001: pengamanan MFA wajib (OD-11) dicatat belum ditegakkan kode.

### 2026-12-22 - v0.3.1

- DPIA-001: folder ekspor keluar memuat biaya dan NIP lengkap (OD-27, ADR-SSK-0016). Aliran, retensi, risiko R10, dan penerima ditambahkan. Keadaannya tetap draf yang belum disetujui.

### 2026-12-17 - v0.3.0

- DPIA-003: foto tamu wajib di kedua saluran (keputusan pemilik, OD-23 bagian foto). Inventaris data, subbagian Foto tamu (status UU 27/2022, SSK tidak mengenali wajah), tiga risiko baru, akibat penolakan, dan poin terbuka bagi pemilik dan bagian hukum.
- OD-11 (MFA pejabat dan admin lembaga) di PRC-001 dan OD-21 (dasar pemrosesan dan nomor HP wajib) di DPIA-003 dicatat sebagai keputusan pemilik.

### 2026-12-17 - v0.2.1

- Menggabungkan perubahan `main` dari #165: Pengendali diisi Dinas Kesehatan dan PPDP "ditunjuk kepala dinas" menurut OD-10. Pejabatnya belum ditunjuk dan DPIA-001 belum disetujui (#152).

### 2026-12-15 - v0.2.0

- DPIA-003 buku tamu dan register PRC-002.

### 2026-12-15 - v0.1.0

- Versi awal.
