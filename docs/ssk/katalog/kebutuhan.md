# Katalog kebutuhan

> Dihasilkan dari `docs/ssk/spec/requirements.yaml` oleh `bun run ssk:spec`. Jangan disunting tangan.

## Persona

| ID | Persona | Tujuan |
| --- | --- | --- |
| PSN-01 | Pegawai pemohon dan pelaksana | Mendapat ST tepat waktu tanpa mengetik ulang dan tahu posisi berkasnya |
| PSN-02 | Pejabat unit (Kepala Bidang, Kepala TU) | Memastikan kegiatan unit perlu dan tidak bentrok |
| PSN-03 | Petugas keuangan | Memastikan biaya tersedia dan tidak ganda |
| PSN-04 | Pejabat akhir (Kepala Dinas, Kepala Puskesmas) | Memutuskan cepat, termasuk dari ponsel |
| PSN-05 | Operator surat | Menerbitkan naskah dengan nomor dan format yang benar |
| PSN-06 | Admin organisasi | Menjaga unit, pejabat, alur, dan templat tetap mutakhir |
| PSN-07 | Auditor | Menelusuri siapa memutuskan apa dan kapan tanpa bisa mengubahnya |
| PSN-08 | Perangkat wilayah (camat, kepala desa, lurah, ketua RW, ketua RT) | Tahu kegiatan kesehatan di wilayahnya sebelum petugas datang |
| PSN-09 | Pemantau (pusat, provinsi, kabupaten) | Melihat sebaran kegiatan tanpa meminta laporan manual |
| PSN-10 | Petugas penerima tamu (resepsionis, satpam, tata usaha) | Mencatat tamu cepat tanpa buku kertas dan tahu siapa yang masih di dalam |
| PSN-11 | Tamu dari luar unit | Mengisi buku tamu dari ponselnya sendiri tanpa antre dan tanpa membuat akun |

## CAP-01 Perencanaan agenda

Slice S1.

### REQ-001 Membuat agenda

Sistem HARUS menyimpan agenda kegiatan sebagai draf milik pembuatnya.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah agenda dibuat per minggu (jejak audit)

- **TST-001-1:** Given pegawai unit A mengisi judul, waktu mulai, waktu selesai, dan unit penyelenggara, When ia menyimpan, Then agenda berstatus draf tampil di daftarnya.
- **TST-001-2:** Given waktu selesai mendahului waktu mulai, When ia menyimpan, Then penyimpanan ditolak dan isian waktu selesai ditandai.
- **TST-001-3:** Given pegawai unit A di lembaga yang juga punya unit B, When ia membuka formulir agenda, Then pilihan unitnya hanya unit aktif tempat ia bekerja dan yang di bawahnya, dan pilihan satu-satunya sudah terpilih.
- **TST-001-4:** Given akun pegawai yang hari ini tidak tercatat bekerja di unit yang aktif, When ia membuka halaman agenda, Then layar menyebut sebabnya dan siapa yang mengaturnya sebagai ganti formulir.
- **TST-001-5:** Given draf agenda milik unit A yang sejak itu sudah tidak aktif, When pembuatnya membuka formulir ubahnya, Then unit A tetap terpilih dan isian lain dapat disimpan.

### REQ-002 Konfirmasi agenda oleh atasan

Sistem HARUS mensyaratkan konfirmasi pejabat unit sebelum sebuah agenda dapat menjadi dasar Surat Tugas.

- **Persona:** PSN-02
- **Prioritas:** Must
- **Ukuran keberhasilan:** lama dari diajukan sampai dikonfirmasi

- **TST-002-1:** Given agenda diajukan pegawai unit A, When pejabat unit A mengonfirmasi, Then status menjadi dikonfirmasi dan tombol Buat ST tersedia.
- **TST-002-2:** Given agenda dibuat oleh pejabat unit A sendiri, When ia mencoba mengonfirmasinya, Then sistem menolak dan menyebut pejabat lain yang berwenang.
- **TST-002-3:** Given agenda yang diajukan, When pejabat unit mengembalikannya dengan alasan, Then pembuatnya melihat di daftar bahwa drafnya dikembalikan dan membaca alasan, waktu, serta pihaknya di detail agenda.
- **TST-002-4:** Given draf yang dikembalikan, When pembuatnya mengubah lalu mengajukannya lagi, Then alasan pengembaliannya tetap terbaca oleh pejabat yang meninjaunya sampai agendanya dikonfirmasi.
- **TST-002-5:** Given agenda usulan unit A dan Plh kepala unit A yang bekerja di unit lain, When ia mengonfirmasi atau mengembalikannya dalam masa jabatannya, Then keputusannya berlaku sama dengan keputusan kepala definitif.
- **TST-002-6:** Given agenda usulan unit A dan pejabat yang membacanya tanpa menjabat di unit A, When ia membukanya, Then tombol Konfirmasi, Kembalikan, dan Batalkan tidak ada, dan layar menyebut bahwa pejabat unit A yang memutuskannya.

### REQ-003 Mencari agenda

Sistem HARUS menampilkan agenda dalam cakupan pengguna, termasuk agenda unit yang sedang ia pimpin, sebagai daftar yang dapat dicari dan sebagai kalender bulanan.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase agenda yang ditemukan tanpa bantuan pada uji usabilitas

- **TST-003-1:** Given 3 agenda unit A dan 2 agenda unit B pada bulan yang sama, When pegawai unit A membuka daftar, Then hanya 3 agenda tampil.
- **TST-003-2:** Given kata kunci yang tidak cocok dengan agenda mana pun, When ia mencari, Then tampil keadaan tanpa hasil dengan tombol Hapus pencarian.
- **TST-003-3:** Given Plt kepala unit A yang bekerja di unit B, When ia membuka daftar agenda dalam masa jabatannya, Then agenda unit A tampil bersama agenda dalam cakupan unit B, sedangkan agenda unit di bawah unit A tidak tampil.
- **TST-003-4:** Given masa jabatan kepala unit A yang belum mulai, sudah habis, atau diakhiri lebih awal, When pemegangnya yang bekerja di unit lain membuka daftar agenda atau tautan sebuah agenda unit A, Then agenda itu tidak tampil dan tautannya dijawab tidak ditemukan.

### REQ-004 Membatalkan agenda

Sistem HARUS menolak pembatalan agenda yang masih memiliki Surat Tugas aktif.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pembatalan yang ditolak karena ST aktif

- **TST-004-1:** Given agenda dikonfirmasi tanpa ST, When pembuatnya membatalkan dengan alasan, Then status menjadi dibatalkan dan alasannya tersimpan.
- **TST-004-2:** Given agenda dengan satu ST yang sedang ditinjau, When pembuatnya membatalkan, Then sistem menolak dan menampilkan kode pelacakan ST tersebut.
- **TST-004-3:** Given agenda yang dibatalkan pejabat unit, When pembuatnya membukanya, Then alasan pembatalan, waktunya, dan pihak yang membatalkannya tampil.
- **TST-004-4:** Given agenda unit A tanpa ST aktif, When Plh kepala unit A yang bekerja di unit lain membatalkannya dengan alasan dalam masa jabatannya, Then status menjadi dibatalkan dan alasannya tersimpan.

## CAP-02 Penugasan (ST dan SPD)

Slice S1.

### REQ-005 Membuat ST dari agenda

Sistem HARUS menyalin judul, waktu, dan lokasi agenda ke draf ST sehingga perubahan agenda sesudahnya tidak mengubah ST.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase ST yang lahir dari agenda

- **TST-005-1:** Given agenda dikonfirmasi berjudul Supervisi Imunisasi, When pegawai menekan Buat ST, Then draf ST berisi judul, waktu, dan lokasi yang sama.
- **TST-005-2:** Given ST sudah dibuat dari agenda, When judul agenda diubah, Then judul ST tidak berubah.
- **TST-005-3:** Given ST yang dibuat dari agenda, When rinciannya atau tinjauan persetujuannya dibuka, Then tanggal agenda asalnya tampil, juga bagi pejabat yang tidak boleh membuka agenda itu.
- **TST-005-4:** Given ST yang berlangsung lebih lama daripada agenda asalnya, When pembuatnya membuka langkah Periksa atau pejabat membuka tinjauannya, Then peringatan menyebut tanggal dan jumlah hari keduanya, dan ST tetap dapat diajukan serta diputuskan.
- **TST-005-5:** Given agenda dikonfirmasi milik unit A dan pembaca yang tidak boleh membuat ST untuk unit A, When ia membuka agenda itu atau tautan formulir ST-nya, Then tombol dan formulirnya tidak ada, dan layar menyebut bahwa pegawai unit A yang membuatnya.
- **TST-005-6:** Given agenda dikonfirmasi milik unit yang sudah tidak aktif, When pegawainya membuka agenda itu atau tautan formulir ST-nya, Then tombol dan formulirnya tidak ada, dan layar menyebut bahwa unit itu sudah tidak aktif.

### REQ-006 Membuat ST tanpa agenda

Sistem HARUS mewajibkan dasar penugasan pada ST yang dibuat tanpa agenda.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase ST tanpa agenda

- **TST-006-1:** Given pegawai membuat ST tanpa agenda dan mengisi dasar penugasan, When ia menyimpan, Then draf ST tersimpan.
- **TST-006-2:** Given dasar penugasan kosong, When ia mengajukan ST tanpa agenda, Then pengajuan ditolak dan isian dasar ditandai.
- **TST-006-3:** Given pegawai unit A di lembaga yang juga punya unit B, When ia membuka formulir ST tanpa agenda, Then pilihan unitnya hanya unit aktif tempat ia bekerja dan yang di bawahnya, dan pilihan satu-satunya sudah terpilih.
- **TST-006-4:** Given akun pegawai yang hari ini tidak tercatat bekerja di unit yang aktif, When ia membuka formulir ST tanpa agenda, Then layar menyebut sebabnya dan siapa yang mengaturnya sebagai ganti formulir.

### REQ-007 Pelaksana dari data pegawai

Sistem HARUS mengambil nama, NIP, pangkat, dan jabatan pelaksana dari data pegawai pada saat ST diajukan.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah ST dikembalikan karena salah data pelaksana

- **TST-007-1:** Given pegawai dipilih sebagai pelaksana, When ST diajukan, Then jabatan yang berlaku hari itu tersimpan dalam cuplikan ST.
- **TST-007-2:** Given pelaksana naik jabatan setelah ST diajukan, When ST dicetak, Then jabatan pada cuplikan yang tampil.
- **TST-007-3:** Given akhir masa kerja pegawai dicatat untuk pekan depan, When ST diajukan hari ini, Then ia tetap diterima sebagai pelaksana; mulai harinya ia ditolak.
- **TST-007-4:** Given pelaksana di konsep ST yang tidak dapat dipilih lagi, When langkah Pelaksana disimpan atau ST diajukan, Then layar menyebut namanya dan menuntun ke barisnya, dan ST dapat diajukan sesudah ia dikeluarkan.

### REQ-008 Tujuan dan tanggal

Sistem HARUS menerima satu atau lebih tujuan berurutan yang tanggalnya berada di dalam rentang ST.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah galat validasi tanggal per ST

- **TST-008-1:** Given ST tanggal 12 sampai 14, When dua tujuan diisi pada tanggal 12 dan 13, Then keduanya tersimpan berurutan.
- **TST-008-2:** Given ST tanggal 12 sampai 14, When tujuan diisi tanggal 15, Then penyimpanan ditolak dan baris tujuan ditandai.

### REQ-009 Rincian biaya dihitung server

Sistem HARUS menghitung jumlah setiap baris biaya dan totalnya di server dari volume dan harga satuan.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** selisih total antara ST dan SPJ (diukur mulai slice S2)

- **TST-009-1:** Given baris 3 hari x Rp 100.000 dan 1 kali x Rp 250.000, When biaya disimpan, Then total yang dikembalikan adalah 550000.00.
- **TST-009-2:** Given klien mengirim jumlah baris yang tidak sama dengan volume x harga satuan, When biaya disimpan, Then nilai klien diabaikan dan jumlah server yang tersimpan.

### REQ-010 Mencegah penugasan bentrok

Sistem HARUS menolak pengajuan ST berbiaya bila seorang pelaksana sudah tercantum pada ST berbiaya aktif lain di tanggal yang sama.

- **Persona:** PSN-03
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah bentrok yang dicegah per bulan

- **TST-010-1:** Given pegawai P tercantum pada ST berbiaya aktif tanggal 12 sampai 14, When ST berbiaya lain untuk P tanggal 14 diajukan, Then pengajuan ditolak dan ST yang bentrok disebut.
- **TST-010-2:** Given salah satu dari dua ST tidak berbiaya, When ST kedua diajukan, Then pengajuan diterima dengan peringatan bentrok yang terlihat penyetuju.

### REQ-011 Pengajuan mengunci isi

Sistem HARUS mengunci isi ST dan menyimpan sidik jarinya (SHA-256) pada setiap pengajuan.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol keputusan yang merujuk sidik jari usang

- **TST-011-1:** Given draf ST lengkap, When diajukan, Then status menjadi ditinjau dan isi tidak dapat diubah.
- **TST-011-2:** Given penyetuju membuka tinjauan putaran 1, When ST sudah diajukan ulang sebagai putaran 2, Then keputusan atas putaran 1 ditolak sebagai usang.
- **TST-011-3:** Given perubahan di sebuah langkah yang belum disimpan, When pembuat ST membuka langkah terakhir, Then layar menyebut langkah itu, dan ST baru dapat diajukan sesudah perubahannya disimpan.

### REQ-012 Membatalkan ST

Sistem HARUS menyimpan alasan setiap pembatalan ST.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pembatalan per alasan

- **TST-012-1:** Given draf ST milik sendiri, When pembuatnya membatalkan dengan alasan, Then status menjadi dibatalkan dan ST tetap dapat dibaca.
- **TST-012-2:** Given ST yang sudah diterbitkan, When pembuatnya mencoba membatalkan, Then sistem menolak dan mengarahkan ke pencabutan oleh pejabat.

### REQ-013 Garis waktu ST

Sistem HARUS menampilkan setiap perubahan status ST beserta waktu, pelaku, dan alasannya kepada pembuat dan pelaksana.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pertanyaan status lewat jalur lain (survei pilot)

- **TST-013-1:** Given ST dikembalikan Sekretaris dengan alasan, When pelaksana membuka ST, Then nama jabatan, waktu, dan alasan tampil.
- **TST-013-2:** Given pegawai yang bukan pembuat, pelaksana, atau penyetuju, When ia membuka tautan ST itu, Then sistem menjawab tidak ditemukan.
- **TST-013-3:** Given ST dikembalikan, ditolak, dibatalkan, atau dicabut, When pembacanya membuka ST itu, Then pelaku, waktu, dan alasannya tampil di atas isinya, dan kejadian yang sama tercatat di garis waktu.
- **TST-013-4:** Given ST menunggu keputusan atau penerbitan, When pembacanya membuka ST itu atau daftarnya, Then jabatan yang memegangnya sekarang tampil; layar ST-nya juga menyebut nama pejabatnya dan sejak kapan, juga sesudah pejabatnya berganti.
- **TST-013-5:** Given draf atau ST yang dikembalikan, When pelaksana yang bukan pembuatnya membukanya, Then isinya tampil tanpa formulir, tombol ajukan, dan tombol batal, dan layar menyebut bahwa hanya pembuatnya yang dapat mengubahnya.

## CAP-03 Persetujuan bertingkat

Slice S1.

### REQ-014 Alur persetujuan menurut kebijakan

Sistem HARUS menyusun langkah persetujuan dari kebijakan yang berlaku untuk tingkat organisasi pembuat ST pada tanggal pengajuan.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah perubahan alur tanpa rilis kode

- **TST-014-1:** Given kebijakan dinas versi 2 berlaku mulai 1 Februari, When ST dinas diajukan 31 Januari, Then langkah versi 1 yang dipakai sampai ST selesai.
- **TST-014-2:** Given tingkat organisasi tanpa kebijakan terbit, When ST diajukan, Then pengajuan ditolak dengan pesan bahwa alur belum ditetapkan.

### REQ-015 Langkah keuangan bersyarat

Sistem HARUS menandai langkah keuangan sebagai dilewati bila ST tidak berbiaya.

- **Persona:** PSN-03
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase ST tidak berbiaya yang melewati langkah keuangan

- **TST-015-1:** Given ST tanpa baris biaya, When diajukan, Then langkah keuangan tercatat dilewati beserta alasannya dan tidak masuk antrean keuangan.
- **TST-015-2:** Given ST tanpa baris biaya, When langkah sebelum pejabat akhir selesai, Then ST tetap menunggu persetujuan pejabat akhir.

### REQ-016 Persetujuan akhir tidak dapat dilewati

Sistem HARUS mewajibkan persetujuan pejabat akhir pada setiap ST.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol ST terbit tanpa keputusan pejabat akhir

- **TST-016-1:** Given kebijakan yang langkah akhirnya diberi syarat, When admin menerbitkannya, Then penerbitan kebijakan ditolak.
- **TST-016-2:** Given semua langkah sebelum pejabat akhir disetujui, When operator mencoba menerbitkan dokumen, Then sistem menolak karena ST belum disetujui.

### REQ-017 Hanya pejabat yang sedang menjabat

Sistem HARUS menerima keputusan hanya dari orang yang memegang jabatan langkah aktif pada saat keputusan dibuat.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah percobaan keputusan yang ditolak

- **TST-017-1:** Given Plt Kepala Bidang berlaku 10 sampai 20 Maret, When ia memutuskan pada 15 Maret, Then keputusan tercatat dengan kapasitas Plt.
- **TST-017-2:** Given masa Plt berakhir 20 Maret, When ia memutuskan pada 21 Maret, Then sistem menolak keputusan.

### REQ-018 Pemisahan tugas

Sistem HARUS menolak keputusan dari pembuat ST, dari pelaksana ST itu, dan dari orang yang sudah memutuskan langkah lain pada putaran yang sama.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol pelanggaran pada pemeriksaan jejak audit

- **TST-018-1:** Given Kepala Bidang tercantum sebagai pelaksana, When langkah Kepala Bidang aktif, Then ia tidak dapat memutuskan dan sistem meminta pejabat pengganti.
- **TST-018-2:** Given satu orang memegang dua jabatan dalam alur, When ia sudah memutuskan langkah 1, Then langkah kedua menolak keputusannya.

### REQ-019 Setujui, kembalikan, atau tolak

Sistem HARUS mewajibkan alasan pada setiap keputusan mengembalikan atau menolak.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** sebaran alasan pengembalian

- **TST-019-1:** Given penyetuju memilih Kembalikan tanpa alasan, When ia mengirim, Then keputusan ditolak dan isian alasan ditandai.
- **TST-019-2:** Given penyetuju memilih Tolak dengan alasan, When ia mengirim, Then ST berakhir sebagai ditolak dan pembuatnya diberi tahu.

### REQ-020 Putaran baru setelah dikembalikan

Sistem HARUS memulai putaran persetujuan baru dari langkah pertama ketika ST yang dikembalikan diajukan ulang.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** rata-rata putaran per ST

- **TST-020-1:** Given ST dikembalikan di langkah 3, When diajukan ulang, Then putaran 2 dimulai dari langkah 1 dan keputusan putaran 1 tetap terbaca.
- **TST-020-2:** Given putaran 2 berjalan, When penyetuju membuka tinjauan, Then bagian yang berubah sejak putaran 1 ditandai.

### REQ-021 Antrean persetujuan

Sistem HARUS menampilkan kepada penyetuju hanya ST yang menunggu keputusannya, terurut dari yang paling lama menunggu, dan menandai terlambat langkah yang terbuka melewati batas tunggunya (bawaan 2 hari kerja, OD-07) tanpa menyediakan jalan pintas.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** median lama tunggu per langkah

- **TST-021-1:** Given 4 ST menunggu Sekretaris dan 2 menunggu keuangan, When Sekretaris membuka antrean, Then 4 ST tampil dengan yang terlama di atas.
- **TST-021-2:** Given antrean kosong, When dibuka, Then tampil keterangan bahwa tidak ada ST yang menunggu.
- **TST-021-3:** Given langkah Sekretaris terbuka Kamis pukul 09.00 tanpa batas tunggu khusus, When antrean dibuka Senin pukul 09.01, Then ST itu bertanda Terlambat; bila dibuka Senin pukul 08.59, belum bertanda.
- **TST-021-4:** Given pemohon menganggap ST-nya mendesak, When ia mencari cara mempercepat, Then sistem tidak menyediakan jalur yang melewati atau mendahului langkah persetujuan.

### REQ-022 Penanda tugas dalam aplikasi

When sebuah langkah persetujuan menjadi aktif, sistem HARUS menampilkannya sebagai tugas di Beranda pemegang jabatannya beserta jumlah yang menunggu.

- **Persona:** PSN-04
- **Prioritas:** Should
- **Ukuran keberhasilan:** lama dari langkah aktif sampai dibuka

- **TST-022-1:** Given langkah keuangan menjadi aktif, When pejabat keuangan masuk, Then satu tugas berisi kode pelacakan dan tautan tampil di Beranda.
- **TST-022-2:** Given langkah keuangan dilewati, When ST maju, Then pejabat keuangan tidak melihat tugas untuk ST itu.

### REQ-051 Isian SPD

Sistem HARUS mewajibkan tempat berangkat dan alat angkut pada ST berbiaya.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase SPD yang dilengkapi tulisan tangan sebelum ditandatangani

- **TST-051-1:** Given ST berbiaya tanpa tempat berangkat, When pegawai melanjutkan ke pemeriksaan, Then langkah itu ditolak dan isiannya ditandai.
- **TST-051-2:** Given ST tanpa biaya, When pegawai mengisinya, Then tempat berangkat dan alat angkut tidak ditanyakan.

### REQ-040 ST dari unit di bawah lembaga

Sistem HARUS meminta persetujuan pimpinan subunit hanya bila ST dibuat dari subunit.

- **Persona:** PSN-02
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase ST subunit yang melewati pimpinannya

- **TST-040-1:** Given ST dibuat dari Pustu Desa Contoh, When diajukan, Then langkah pertama menunggu penanggung jawab pustu.
- **TST-040-2:** Given ST dibuat langsung atas nama puskesmas, When diajukan, Then langkah pimpinan subunit tercatat dilewati dan langkah tata usaha menjadi yang pertama.
- **TST-040-3:** Given ST dibuat staf tata usaha puskesmas, When diajukan, Then kepala tata usaha hanya diminta memutuskan satu kali.

### REQ-082 Beranda menyebut semua yang menunggu pembacanya

Sistem HARUS menampilkan di Beranda setiap pekerjaan S1 yang menunggu tindakan pembacanya, yang paling lama menunggu lebih dulu, dan tidak menyatakan bahwa tidak ada yang menunggu selama ada bagian yang gagal dimuat atau tidak ditampilkan.

- **Persona:** PSN-01
- **Prioritas:** Should
- **Ukuran keberhasilan:** lama dari sebuah pekerjaan mulai menunggu sampai dibuka

- **TST-082-1:** Given ST buatan seorang pegawai dikembalikan, When ia membuka Beranda, Then ST itu tampil dengan waktu pengembaliannya dan tautan untuk memperbaikinya.
- **TST-082-2:** Given agenda buatan seorang pegawai dikembalikan, When ia membuka Beranda, Then agenda itu tampil dengan waktu pengembaliannya dan tautan untuk memperbaikinya.
- **TST-082-3:** Given agenda usulan di unit yang dijabat pembaca, When ia membuka Beranda, Then agenda itu tampil sebagai menunggu konfirmasinya, kecuali bila ia sendiri pembuatnya.
- **TST-082-4:** Given ST yang sudah disetujui, When operator surat institusinya membuka Beranda, Then ST itu tampil dengan tautan untuk menerbitkannya, kecuali bila ia pernah memutuskan ST itu.
- **TST-082-5:** Given pekerjaan yang menunggu orang lain, When seorang pengguna membuka Beranda, Then pekerjaan itu tidak tampil, juga bila ia boleh membacanya di daftar.
- **TST-082-6:** Given beberapa pekerjaan menunggu, When Beranda dibuka, Then yang paling lama menunggu berada paling atas dan hanya tautannya yang tampil sebagai tombol utama.
- **TST-082-7:** Given salah satu daftar gagal dimuat, When Beranda dibuka, Then pekerjaan dari daftar lain tetap tampil, bagian yang gagal disebut dengan tombol untuk mencoba lagi, dan layar tidak menyatakan bahwa tidak ada yang menunggu.
- **TST-082-8:** Given sebuah daftar memuat lebih dari satu halaman, When Beranda dibuka, Then jumlahnya disebut sebagai lebih dari yang tampil.
- **TST-082-9:** Given tidak ada yang menunggu dan semua daftar terbaca, When Beranda dibuka, Then layar mengatakannya.

## CAP-04 Dokumen resmi dan penomoran

Slice S1.

### REQ-023 Nomor surat saat terbit

Sistem HARUS memberi nomor surat unik per unit, jenis dokumen, dan tahun pada saat dokumen diterbitkan.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol nomor ganda

- **TST-023-1:** Given dua operator menerbitkan dua ST unit yang sama secara bersamaan, When keduanya selesai, Then keduanya mendapat nomor urut berbeda.
- **TST-023-2:** Given ST yang belum disetujui, When operator mencoba menerbitkan, Then tidak ada nomor yang terpakai.

### REQ-024 Nomor tidak dipakai ulang

Sistem HARUS mempertahankan nomor dokumen yang dicabut dalam buku nomor dengan status batal.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** kesesuaian buku nomor dengan dokumen (pemeriksaan bulanan)

- **TST-024-1:** Given ST nomor 014 dicabut, When ST berikutnya terbit, Then ia bernomor 015.
- **TST-024-2:** Given buku nomor tahun berjalan, When auditor membukanya, Then nomor 014 tampil sebagai batal beserta alasannya.

### REQ-025 Dokumen tidak berubah setelah terbit

Sistem HARUS menyimpan isi dokumen terbit beserta versi templatnya sebagai cuplikan yang tidak dapat diubah.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol selisih sidik jari pada pemeriksaan berkala

- **TST-025-1:** Given ST terbit dengan templat versi 3, When templat versi 4 diterbitkan, Then ST itu tetap tercetak dengan versi 3.
- **TST-025-2:** Given dokumen sudah terbit, When peran aplikasi mencoba mengubah isinya di database, Then database menolak.

### REQ-026 Mencetak ST dan SPD

Sistem HARUS menyediakan tampilan cetak ST, dan SPD per pelaksana bila ST berbiaya, dari cuplikan dokumen terbit.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah cetak ulang per dokumen

- **TST-026-1:** Given ST berbiaya dengan 3 pelaksana, When operator menerbitkan, Then tersedia 1 ST dan 3 SPD.
- **TST-026-2:** Given ST tidak berbiaya, When operator menerbitkan, Then hanya ST yang tersedia.
- **TST-026-3:** Given surat terbit dari ST berbiaya dengan 3 pelaksana, When pratinjau cetak salah satu SPD dibuka, Then layar menyebut pelaksana SPD itu, dan daftar surat lain dari ST yang sama menyebut pelaksana setiap SPD.

### REQ-027 Mengunggah dokumen bertanda tangan

Sistem HARUS menyimpan pindaian dokumen bertanda tangan sebagai berkas privat beserta sidik jari SHA-256.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase dokumen terbit yang sudah diunggah

- **TST-027-1:** Given dokumen terbit, When operator mengunggah PDF 2 MB dan pemindaian menyatakannya bersih, Then status menjadi ditandatangani dan sidik jarinya tampil.
- **TST-027-2:** Given berkas bukan PDF walaupun namanya berakhiran pdf, When diunggah, Then sistem menolak dan tidak menyimpan berkas.
- **TST-027-3:** Given ST terbit beserta SPD, When pindaian ST dinyatakan bersih, Then ST itu berstatus ditandatangani, ditemukan lewat saringan statusnya, dan garis waktunya menyebut kapan; pindaian SPD yang bersih tidak mengubah status ST.
- **TST-027-4:** Given pindaian yang menunggu pemeriksaan dan layar surat masih terbuka, When pemeriksaannya selesai, Then layar itu menyebut hasilnya beserta nomor suratnya tanpa dimuat ulang; pindaian yang ditolak menyebut alasannya dan apa yang perlu dilakukan.
- **TST-027-5:** Given surat yang sudah ditandatangani, When pindaian penggantinya menunggu atau ditolak, Then layar menyebut keadaan penggantinya, dan pindaian yang lama tetap berlaku dan dapat diunduh.
- **TST-027-6:** Given surat yang dicabut selama pindaiannya menunggu, When layar suratnya dibuka, pemantauan berjalan, atau ekspor keluar dijalankan, Then tidak satu pun menunggu pindaian itu.

### REQ-028 Mencabut dokumen terbit

Sistem HARUS mengizinkan pencabutan dokumen terbit hanya oleh pejabat akhir dengan alasan.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pencabutan per alasan

- **TST-028-1:** Given ST terbit salah tanggal, When pejabat akhir mencabut dengan alasan, Then ST berstatus dicabut dan cetakannya bertanda DICABUT.
- **TST-028-2:** Given operator surat tanpa jabatan akhir, When ia mencoba mencabut, Then sistem menolak.

### REQ-029 Mengelola templat naskah

Sistem HARUS menerbitkan perubahan templat naskah sebagai versi baru yang disetujui orang selain penyusunnya.

- **Persona:** PSN-06
- **Prioritas:** Should
- **Ukuran keberhasilan:** jumlah versi templat per tahun

- **TST-029-1:** Given draf templat disusun admin A, When admin B menerbitkannya, Then versi baru berlaku untuk dokumen berikutnya.
- **TST-029-2:** Given draf templat disusun admin A, When admin A mencoba menerbitkannya, Then sistem menolak.
- **TST-029-3:** Given daftar blok templat masih kosong, When admin memilih "Pakai susunan baku", Then blok susunan Lampiran I untuk naskah itu terisi berurutan dan belum tersimpan.

### REQ-049 Bentuk cetak menurut tata naskah daerah

Sistem HARUS mencetak ST dan SPD dengan susunan Lampiran I Peraturan Bupati Kotawaringin Barat Nomor 7 Tahun 2025.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah surat yang dikembalikan karena bentuknya salah

- **TST-049-1:** Given ST puskesmas sudah terbit, When operator membuka pratinjau cetak, Then kop memuat pemerintah kabupaten, dinas kesehatan, dan nama puskesmas yang ditebalkan.
- **TST-049-2:** Given SPD untuk satu pelaksana, When operator mencetaknya, Then keluar dua halaman A4 dengan halaman belakang berisi kolom tiba dan berangkat.
- **TST-049-3:** Given ST berbiaya yang disetujui, When SPD satu pelaksana dicetak, Then sepuluh baris formulir tampil bernomor, termasuk alat angkut, tempat berangkat, lama perjalanan, akun, dan nomor ST-nya.
- **TST-049-4:** Given SPD dengan sampai empat tujuan, When halaman belakangnya dicetak, Then bagian I sampai VIII tampil berurutan.
- **TST-049-5:** Given ST dengan empat pelaksana, When dicetak, Then Dasar, Kepada, dan Untuk tampil berurutan pada satu halaman A4.

### REQ-050 Penanda tangan SPD terpisah

Sistem HARUS menolak penerbitan SPD selama pejabat penerbit SPD lembaga itu belum ditetapkan.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol SPD tanpa penerbit yang berwenang

- **TST-050-1:** Given ST berbiaya disetujui dan pejabat penerbit SPD terdaftar, When operator menerbitkan, Then SPD memuat nama pejabat itu dan ST memuat kepala lembaga.
- **TST-050-2:** Given ST berbiaya dan jabatan penerbit SPD kosong, When operator menerbitkan, Then penerbitan ditolak dan tidak ada nomor yang terpakai.

### REQ-080 Logo pada kop surat

Sistem HARUS mencetak pada kop ST dan SPD logo daerah di kiri dan, untuk UPTD, logo UPTD di kanan, dari gambar yang diunggah admin lembaga.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah surat yang terbit tanpa logo daerah sesudah logo itu diunggah (nol)

- **TST-080-1:** Given admin lembaga dinas mengunggah logo daerah, When ST puskesmas terbit sesudahnya, Then kopnya memuat logo daerah di kiri.
- **TST-080-2:** Given puskesmas dengan logonya sendiri, When ST puskesmas itu terbit, Then logonya tercetak di kanan dan ST lembaga lain tidak memuatnya.
- **TST-080-3:** Given admin lembaga puskesmas, When ia mencoba mengunggah logo daerah atau logo lembaga lain, Then API dan database menolaknya.
- **TST-080-4:** Given berkas yang isinya bukan PNG atau JPEG, misalnya SVG bernama logo.png, When berkas itu diunggah, Then sistem menolaknya dengan UNSUPPORTED_FILE dan tidak menyimpan apa pun.
- **TST-080-5:** Given gambar di atas 1 MiB atau di atas 4000 piksel, When gambar itu diunggah, Then sistem menolaknya dan logo yang berlaku tidak berubah.
- **TST-080-6:** Given surat yang sudah terbit, When logonya diganti atau dilepas dari kop, Then cetakan surat itu tetap memuat logo yang lama.
- **TST-080-7:** Given belum ada logo, When surat dicetak, Then kopnya memuat teksnya saja, dengan susunan yang sama seperti sebelum logo ada.
- **TST-080-8:** Given surat dengan logo, When cetakannya dibaca alat bantu, Then setiap logo punya teks pengganti yang menyebut pemiliknya.

## CAP-05 Data induk organisasi dan pejabat

Slice S1.

### REQ-030 Unit organisasi

Sistem HARUS menyimpan setiap unit dengan tingkat organisasi, unit induk, dan kode surat yang unik.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** kelengkapan unit terhadap struktur organisasi resmi

- **TST-030-1:** Given puskesmas baru didaftarkan di bawah dinas dengan kode surat PKM-X, When disimpan, Then ia dapat dipilih sebagai unit pembuat ST.
- **TST-030-2:** Given kode surat PKM-X sudah dipakai, When unit lain memakai kode yang sama, Then penyimpanan ditolak.

### REQ-031 Register pejabat bertanggal

Sistem HARUS menyimpan pemegang jabatan dengan kapasitas (definitif, Plt, atau Plh), nomor keputusan, dan masa berlaku.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah langkah persetujuan tanpa pejabat

- **TST-031-1:** Given Kepala Bidang cuti, When admin menetapkan Plh tanggal 3 sampai 7, Then Plh menerima antrean selama tanggal itu.
- **TST-031-2:** Given jabatan sudah punya pemegang definitif yang berlaku, When admin menambah pemegang definitif kedua pada tanggal yang sama, Then sistem menolak.
- **TST-031-3:** Given masa jabatan yang diakhiri lebih awal, When register pejabat dibuka, Then hari berakhirnya dan alasannya tampil.

### REQ-032 Kebijakan alur berversi

Sistem HARUS menerbitkan perubahan alur persetujuan sebagai versi baru yang tidak memengaruhi ST yang sedang berjalan.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah versi kebijakan

- **TST-032-1:** Given ST sedang di langkah 2 versi 1, When versi 2 diterbitkan, Then ST itu tetap memakai versi 1.
- **TST-032-2:** Given versi 1 sudah terbit, When admin mencoba mengubah langkahnya, Then sistem menolak dan menawarkan versi baru.

### REQ-038 Hierarki unit yang sah

Sistem HARUS menolak unit yang jenis induknya tidak diizinkan oleh struktur organisasi.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol unit tanpa induk yang sah

- **TST-038-1:** Given Puskesmas Contoh 1 terdaftar, When admin menambah Pustu Desa Contoh di bawahnya, Then pustu tersimpan dengan tingkat organisasi puskesmas.
- **TST-038-2:** Given UPTD Laboratorium Kesehatan terdaftar, When admin menambah pustu di bawahnya, Then penyimpanan ditolak dan jenis induk yang sah disebut.

### REQ-039 Wilayah kerja unit

Sistem HARUS menolak desa atau kelurahan yang sudah menjadi wilayah kerja puskesmas lain.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah desa dan kelurahan tanpa puskesmas

- **TST-039-1:** Given Puskesmas Contoh 1 membawahi tiga desa, When admin menetapkan Pustu Desa Contoh untuk satu desa di antaranya, Then wilayah pustu tersimpan.
- **TST-039-2:** Given Desa Contoh milik Puskesmas Contoh 1, When admin menambahkannya ke Puskesmas Contoh 2, Then penyimpanan ditolak dan puskesmas pemiliknya disebut.

### REQ-078 Pangkat, jabatan, dan tingkat biaya pegawai

Sistem HARUS menyimpan pangkat, jabatan, dan tingkat biaya perjalanan dinas pegawai beserta tanggal mulai berlakunya, dicatat oleh admin lembaga tempat pegawai itu bekerja.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pegawai aktif tanpa jabatan tercatat yang berlaku hari ini

- **TST-078-1:** Given pegawai tanpa jabatan tercatat, When admin lembaganya mencatat pangkat, jabatan, tingkat biaya, dan tanggal mulai, Then ST dan SPD yang diajukan sejak tanggal itu mencetaknya.
- **TST-078-2:** Given jabatan yang sedang berlaku, When jabatan baru dicatat, Then jabatan lama berakhir pada tanggal mulai yang baru dan surat yang sudah terbit tidak berubah.
- **TST-078-3:** Given salah ketik pada jabatan yang tercatat, When isian yang benar dicatat dengan tanggal mulai yang sama, Then isian lama dibatalkan tanpa dihapus dan isian baru yang berlaku.
- **TST-078-4:** Given pegawai lembaga lain, When admin lembaga mencatat jabatannya, Then API dan database menolaknya.
- **TST-078-5:** Given pegawai non-ASN, When pangkatnya dikosongkan, Then isian diterima dan tingkat biaya tetap wajib.
- **TST-078-6:** Given pegawai pindah unit dan jabatannya di unit baru belum dicatat, When ST-nya diajukan, Then jabatan lama tidak tercetak dan pegawai itu tampil sebagai belum terisi.
- **TST-078-7:** Given ST puskesmas ditandatangani Plt. dari dinas, When operator puskesmas menerbitkannya, Then pangkat penanda tangan tercetak dan jabatan pegawai dinas lain tetap tidak terbaca olehnya.
- **TST-078-8:** Given pegawai pindah unit, When lembaga barunya mencatat jabatan mulai tanggal sebelum kepindahannya, Then isian ditolak dengan tanggal paling awalnya dan jabatan di unit lama tidak berubah.
- **TST-078-9:** Given mutasi pegawai dicatat untuk pekan depan, When jabatannya dicatat hari ini, Then lembaga lamanya yang dapat mencatat, hanya untuk tanggal mulai sebelum hari mutasi, dan lembaga barunya belum.
- **TST-078-10:** Given dua pelaksana dan salah satunya tanpa jabatan tercatat yang berlaku, When pembuat ST membuka langkah terakhir, Then hanya nama pelaksana itu yang diperingatkan dan ST tetap dapat diajukan.
- **TST-078-11:** Given semua pelaksana punya jabatan tercatat yang berlaku, termasuk pegawai non-ASN tanpa pangkat, When pembuat ST membuka langkah terakhir, Then tidak ada peringatan.
- **TST-078-12:** Given pelaksana yang sudah berhenti sejak konsep ST ditulis dan tanpa jabatan tercatat, When pembuat ST membuka langkah terakhir, Then ia tidak disebut di peringatan itu, sebab pengajuannya ditolak (REQ-007).

### REQ-079 Daftar bersama sumber dana dan kode rekening

Sistem HARUS menerima pada baris biaya ST hanya sumber dana dan kode rekening yang aktif di satu daftar bersama, yang diisi admin lembaga dinas untuk semua lembaga.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah ST yang diajukan dengan kode di luar daftar aktif (nol)

- **TST-079-1:** Given admin lembaga dinas, When ia menambah sumber dana, Then pembuat ST di semua lembaga dapat memilihnya.
- **TST-079-2:** Given admin lembaga puskesmas, When ia mencoba menambah atau mengubah butir, Then API dan database menolaknya dan layarnya menyebut siapa yang mengisi daftar itu.
- **TST-079-3:** Given baris biaya dengan kode di luar daftar, When rincian biaya disimpan, Then API dan database menolaknya dan pesannya menunjuk isian itu.
- **TST-079-4:** Given butir yang sudah dipakai, When butir itu dinonaktifkan, Then ia tidak dapat dipilih lagi dan surat yang sudah terbit tidak berubah.
- **TST-079-5:** Given draf dengan butir yang sudah dinonaktifkan, When pembuatnya mengajukan ST itu, Then pengajuan ditolak dan layar menunjuk baris biayanya.
- **TST-079-6:** Given daftar tanpa sumber dana aktif, When pembuat ST membuka langkah biaya, Then layar mengatakan siapa yang mengisi daftar itu.
- **TST-079-7:** Given kode yang aktif pada jenis yang sama, When kode itu ditambahkan lagi dengan huruf besar kecil yang berbeda, Then sistem menolaknya dengan DUPLICATE_CODE.
- **TST-079-8:** Given kode yang salah huruf besar kecilnya, When admin lembaga dinas menonaktifkannya lalu menambahkan yang benar, Then yang benar dapat dipilih dan yang salah ditolak dengan DUPLICATE_CODE bila diaktifkan kembali.

## CAP-06 Akses, audit, dan privasi

Slice S1.

### REQ-033 Akses bercakupan unit

Sistem HARUS menolak setiap baca dan tulis di luar cakupan pengguna, baik di API maupun di database.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** hasil uji akses silang unit dan tenant

- **TST-033-1:** Given pegawai Puskesmas A, When ia meminta ST Puskesmas B lewat ID-nya, Then jawabannya tidak ditemukan dan percobaan tercatat.
- **TST-033-2:** Given koneksi database tanpa konteks pengguna, When tabel SSK dibaca, Then hasilnya nol baris.
- **TST-033-3:** Given mutasi pegawai dicatat untuk pekan depan, When ia membuka SSK hari ini, Then cakupannya masih unit lamanya; mulai harinya, unit barunya.

### REQ-034 Biaya hanya bagi yang berkepentingan

Sistem HARUS menampilkan rincian biaya hanya kepada pembuat, pelaksana, penyetuju langkah, keuangan dalam cakupannya, dan auditor. Pengecualian tertulis (ADR-SSK-0016), ekspor keluar membawa rincian biaya dan hanya dijalankan operator yang ditunjuk, dengan peran basis data tersendiri. Akun yang dibebani, atau sumber dananya bila kode rekening kosong, tercetak pada SPD tanpa jumlah uang (ALG-009 butir 10), sehingga pembaca cetakan melihatnya.

- **Persona:** PSN-03
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah akses biaya yang ditolak

- **TST-034-1:** Given operator surat membuka ST berbiaya, When halaman tampil, Then ia melihat keterangan berbiaya tanpa angka.
- **TST-034-2:** Given keuangan Puskesmas A, When ia membuka biaya ST Puskesmas B, Then sistem menolak.
- **TST-034-3:** Given ST berbiaya pada tenant yang diekspor, When operator menjalankan ekspor keluar, Then baris biaya di folder sama dengan basis data dan lebih dari nol, sedangkan peran worker tetap ditolak membacanya.
- **TST-034-4:** Given operator surat mencetak SPD, When cetakan tampil, Then akun pembebanan tampil tanpa satu pun jumlah uang.

### REQ-035 NIP tersamar

Sistem HARUS menyamarkan NIP pada setiap daftar dan hasil pencarian, dan hanya menampilkannya penuh pada cetakan dokumen dan layar penerbitan. Pengecualian tertulis (ADR-SSK-0016), ekspor keluar membawa NIP lengkap dengan syarat yang sama seperti biaya.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol NIP penuh pada respons daftar (uji otomatis)

- **TST-035-1:** Given daftar pelaksana, When ditampilkan, Then NIP tampil dengan hanya 4 digit terakhir.
- **TST-035-2:** Given cetakan ST terbit, When dibuka operator surat, Then NIP tampil penuh dan pembukaannya tercatat.
- **TST-035-3:** Given surat terbit yang memuat NIP, When ekspor keluar dijalankan, Then cuplikan surat dan bagian identitas putaran memuat NIP lengkap dan cocok dengan sidik jari yang tercatat.

### REQ-036 Jejak audit

Sistem HARUS mencatat pelaku, waktu, objek, dan hasil setiap tulis dan setiap penolakan akses tanpa menyalin data pribadi ke dalam catatan.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** cakupan rute yang tercatat (uji otomatis)

- **TST-036-1:** Given sebuah keputusan persetujuan, When auditor mencari kode pelacakannya, Then catatan pelaku, waktu, dan hasil ditemukan.
- **TST-036-2:** Given catatan audit penerbitan ST, When isinya diperiksa, Then tidak ada nama atau NIP pelaksana.
- **TST-036-3:** Given ekspor keluar tanpa ID operator, atau dengan ID yang bukan pengguna aktif tenant itu, When perintah dijalankan, Then ekspor ditolak sebelum data dibaca dan ID yang tidak sah meninggalkan catatan gagal.
- **TST-036-4:** Given ekspor keluar yang selesai, When catatan auditnya dibaca, Then ID pengguna operator ada pada catatan mulai dan selesai, tanpa nama, NIP, atau angka biaya.
- **TST-036-5:** Given ekspor keluar yang sedang menulis foldernya, When operator menekan Ctrl-C, sekali atau berkali-kali, atau terminalnya terputus, Then tidak ada folder yang tertinggal dan jejak audit mencatat ekspor yang gagal.
- **TST-036-6:** Given folder ekspor yang gagal dihapus, When ekspor berakhir, Then operator membaca nama folder yang tertinggal dan catatan gagalnya menandai hal itu.

### REQ-037 Dapat dipakai di ponsel

Sistem HARUS dapat dipakai untuk meninjau dan memutuskan ST pada lebar layar 360 piksel tanpa gulir mendatar.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** keberhasilan tugas pada uji usabilitas di ponsel

- **TST-037-1:** Given layar 360 piksel, When penyetuju membuka tinjauan, Then ringkasan, alasan, dan tombol keputusan terjangkau tanpa gulir mendatar.
- **TST-037-2:** Given pengguna hanya memakai papan ketik, When ia memutuskan ST, Then setiap kontrol terjangkau dan fokusnya terlihat.

### REQ-077 Faktor kedua bagi pejabat dan admin lembaga

Sistem HARUS menolak pemakaian izin yang hanya dipegang pejabat atau admin lembaga oleh akun yang belum mendaftarkan faktor kedua.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pemegang izin itu yang belum mendaftarkan faktor kedua (pemeriksaan kesiapan keamanan)

- **TST-077-1:** Given pejabat belum mendaftarkan faktor kedua, When ia membuka antrean persetujuan atau mengirim keputusan, Then sistem menolak dengan MFA_ENROLMENT_REQUIRED dan layar menunjuk ke Akun saya.
- **TST-077-2:** Given admin lembaga sudah mendaftarkan faktor kedua, When ia mendaftarkan unit, Then permintaan itu tidak ditolak karena faktor kedua.
- **TST-077-3:** Given operator surat atau pegawai belum mendaftarkan faktor kedua, When ia memakai izinnya sendiri, Then sistem tidak meminta faktor kedua.

### REQ-081 Teks isian tanpa karakter tak terlihat

Sistem HARUS menolak teks isian yang memuat karakter kendali, pengatur arah tulisan, atau karakter lebar nol, dan menyimpan setiap teks dalam satu bentuk baku.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah teks tersimpan yang memuat karakter dari daftar ALG-013 (nol)

- **TST-081-1:** Given judul agenda dengan pengatur arah tulisan, When agenda disimpan lewat API, Then sistem menolaknya dengan VALIDATION_ERROR yang menyebut isian, kode HIDDEN_CHARACTER, dan posisinya, tanpa mengulang isinya.
- **TST-081-2:** Given teks dengan karakter NUL di isian mana pun, When teks itu dikirim, Then jawabannya 400 dan tidak ada yang tersimpan.
- **TST-081-3:** Given uraian tugas dengan baris baru dan tab, When draf ST disimpan, Then baris baru dan tabnya ikut tersimpan.
- **TST-081-4:** Given judul agenda dengan baris baru, When agenda disimpan lewat API, Then sistem menolaknya, sebab judul hanya satu baris.
- **TST-081-5:** Given keterangan agenda dengan emoji gabungan, When agenda disimpan, Then teksnya diterima.
- **TST-081-6:** Given keterangan sumber dana yang hurufnya disusun dari dua karakter, When butir itu disimpan, Then yang tersimpan adalah bentuk satu karakternya.
- **TST-081-7:** Given kode sumber dana yang aktif, When kode yang sama ditambahkan dengan huruf yang disusun dari dua karakter, Then sistem menolaknya dengan DUPLICATE_CODE.
- **TST-081-8:** Given kata kunci pencarian dengan karakter tak terlihat, When daftar dicari, Then sistem menolaknya dengan VALIDATION_ERROR pada isian search.
- **TST-081-9:** Given teks dari dokumen lain yang memuat karakter tak terlihat, When pengguna menempelkannya di sebuah isian, Then karakter itu dibersihkan di depannya dan jumlahnya disebut di bawah isian itu.
- **TST-081-10:** Given teks biasa, When pengguna menempelkannya di sebuah isian, Then teksnya masuk apa adanya tanpa pemberitahuan.
- **TST-081-11:** Given uraian tugas beberapa baris, When ST dibaca di layar atau suratnya dicetak, Then baris-barisnya terpisah seperti saat ditulis.

## CAP-12 Akses pemangku kepentingan wilayah

Slice E1.

### REQ-041 Membagikan agenda ke wilayah

Sistem HARUS menyembunyikan agenda dari pihak luar sampai pejabat unit membagikan ringkasannya ke wilayah tertentu.

- **Persona:** PSN-02
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol agenda terlihat pihak luar tanpa catatan pembagian

- **TST-041-1:** Given agenda dikonfirmasi dan belum dibagikan, When kepala desa membuka jadwal, Then agenda itu tidak tampil.
- **TST-041-2:** Given pejabat unit membagikan ringkasan ke dua RT, When ia menyimpan tanpa mencentang pernyataan bahwa ringkasan tidak mengungkap kondisi kesehatan warga, Then pembagian ditolak.

### REQ-042 Jadwal kegiatan wilayah

Sistem HARUS menampilkan kepada pemangku kepentingan hanya jadwal yang dibagikan ke wilayahnya, wilayah di atasnya, atau wilayah di bawahnya.

- **Persona:** PSN-08
- **Prioritas:** Must
- **Ukuran keberhasilan:** hasil uji akses silang wilayah

- **TST-042-1:** Given jadwal dibagikan ke seluruh Desa Contoh, When ketua RT 02 desa itu membuka jadwal, Then jadwal tampil.
- **TST-042-2:** Given jadwal dibagikan hanya ke RT 05, When ketua RT 02 membuka jadwal atau tautannya, Then jadwal tidak tampil dan tautannya dijawab tidak ditemukan.

### REQ-043 RW membawahi beberapa RT

Sistem HARUS memberi akun RW jadwal semua RT yang terdaftar di bawahnya.

- **Persona:** PSN-08
- **Prioritas:** Must
- **Ukuran keberhasilan:** kesesuaian daftar RT per RW dengan data desa

- **TST-043-1:** Given RW 01 membawahi RT 01, RT 02, dan RT 03, When jadwal dibagikan ke RT 02, Then ketua RW 01 melihatnya.
- **TST-043-2:** Given RT 04 berada di bawah RW 02, When jadwal dibagikan ke RT 04, Then ketua RW 01 tidak melihatnya.

### REQ-044 Rekap kegiatan per jenjang

Sistem HARUS menyajikan rekap kegiatan yang dibagikan hanya sebagai jumlah per unit dan wilayah.

- **Persona:** PSN-09
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pemantau yang membuka rekap per bulan

- **TST-044-1:** Given akun provinsi, When membuka rekap Februari, Then tampil jumlah kegiatan per unit dan per kecamatan tanpa judul kegiatan.
- **TST-044-2:** Given akun RT, When membuka rekap, Then sistem menolak karena jenjangnya hanya berhak atas jadwal.

### REQ-045 Menandai jadwal sudah diterima

Sistem HARUS mencatat siapa yang menandai sebuah jadwal sudah diterima dan kapan.

- **Persona:** PSN-08
- **Prioritas:** Should
- **Ukuran keberhasilan:** persentase jadwal yang ditandai sebelum hari kegiatan

- **TST-045-1:** Given kepala desa melihat jadwal baru, When ia menekan Sudah saya terima, Then unit penyelenggara melihat nama jabatan, wilayah, dan waktunya.
- **TST-045-2:** Given akun provinsi, When mencoba menandai, Then sistem menolak karena jenjangnya hanya memantau.

### REQ-046 Akun pemangku kepentingan bertanggal akhir

Sistem HARUS mewajibkan jenjang, wilayah, dasar penunjukan, dan tanggal akhir pada setiap akun pemangku kepentingan.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol akun aktif melewati tanggal akhir

- **TST-046-1:** Given ketua RT menjabat sampai 31 Desember 2028, When tanggal itu lewat, Then akunnya tidak dapat membuka jadwal apa pun.
- **TST-046-2:** Given admin mengisi akun tanpa tanggal akhir, When ia menyimpan, Then penyimpanan ditolak dan isian tanggal ditandai.

### REQ-047 Data internal tidak keluar

Sistem HARUS menolak akun pemangku kepentingan pada setiap operasi dan layar internal.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** hasil uji semua rute internal dengan akun luar

- **TST-047-1:** Given akun kepala desa, When meminta daftar ST lewat API, Then sistem menolak dan mencatat percobaannya.
- **TST-047-2:** Given jadwal yang dibagikan, When kepala desa membukanya, Then nama pegawai, NIP, biaya, nomor surat, dan status persetujuan tidak ada dalam jawaban.

### REQ-048 Menarik jadwal yang dibagikan

Sistem HARUS menampilkan jadwal yang ditarik sebagai batal kepada penerimanya sampai tanggal kegiatan lewat.

- **Persona:** PSN-02
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah penarikan per alasan

- **TST-048-1:** Given jadwal sudah ditandai diterima, When pejabat unit menariknya dengan alasan, Then penerima melihat tanda Batal dan alasannya.
- **TST-048-2:** Given agenda dibatalkan, When jadwalnya masih aktif, Then jadwal itu ikut ditarik dalam transaksi yang sama.

## CAP-13 Tanda tangan elektronik tersertifikasi (BSrE)

Slice E2.

### REQ-053 Berkas PDF siap tanda tangan

Sistem HARUS membuat satu berkas PDF dari cuplikan dokumen yang isinya tidak berubah di antara pratinjau dan tanda tangan.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol selisih sidik jari antara pratinjau dan berkas yang ditandatangani

- **TST-053-1:** Given ST terbit di jalur TTE, When kepala puskesmas membuka berkasnya, Then sidik jari yang tampil sama dengan berkas yang akan ditandatangani.
- **TST-053-2:** Given berkas di penyimpanan berubah setelah dibuat, When tanda tangan diminta, Then sistem menolak dan mencatat kejadian keamanan.

### REQ-054 Menandatangani dengan TTE

Sistem HARUS membubuhkan TTE tersertifikasi hanya atas tindakan pejabat yang memegang jabatan penanda tangan pada hari itu.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** median lama dari terbit sampai ditandatangani

- **TST-054-1:** Given kepala puskesmas memegang jabatannya dan sertifikatnya aktif, When ia memasukkan kode OTP, Then ST berstatus ditandatangani.
- **TST-054-2:** Given kepala tata usaha membuka tautan yang sama, When ia mencoba menandatangani, Then sistem menolak karena ia bukan penanda tangannya.

### REQ-055 Keadaan sertifikat diperiksa dulu

Sistem HARUS menolak permintaan tanda tangan bila keadaan sertifikat pejabat di BSrE bukan ISSUE.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah penolakan per keadaan sertifikat

- **TST-055-1:** Given sertifikat pejabat berstatus EXPIRED, When ia membuka halaman tanda tangan, Then tampil bahwa masa berlakunya habis dan cara memperbaruinya.
- **TST-055-2:** Given sertifikat berstatus ISSUE, When ia membuka halaman itu, Then tombol Minta kode OTP tersedia.

### REQ-056 Rahasia penanda tangan tidak disimpan

Sistem HARUS meneruskan OTP atau passphrase ke layanan tanda tangan tanpa menyimpannya di database, log, jejak audit, atau antrean.

- **Persona:** PSN-04
- **Prioritas:** Must
- **Ukuran keberhasilan:** hasil pemeriksaan log dan cadangan

- **TST-056-1:** Given pejabat menandatangani dengan OTP, When log dan jejak audit diperiksa, Then kodenya tidak ditemukan di mana pun.
- **TST-056-2:** Given layanan tanda tangan tidak menjawab, When sistem mencatat kegagalannya, Then catatan itu tidak memuat isi permintaan.

### REQ-057 Hasil tanda tangan diverifikasi

Sistem HARUS menandai dokumen ditandatangani hanya setelah verifikasi menyatakan berkasnya utuh dan penanda tangannya sesuai.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol dokumen bertanda tangan yang gagal diverifikasi ulang

- **TST-057-1:** Given layanan mengembalikan berkas bertanda tangan, When verifikasi menyatakan utuh dan nama penanda tangan sesuai, Then dokumen berstatus ditandatangani.
- **TST-057-2:** Given verifikasi menyatakan penanda tangannya orang lain, When hasilnya diterima, Then dokumen tetap menunggu dan operator diberi tahu.

### REQ-058 Memeriksa keaslian lewat kode QR

Sistem HARUS menampilkan kepada pemindai kode QR hanya jenis, nomor, tanggal, jabatan penanda tangan, dan keadaan dokumen.

- **Persona:** PSN-08
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah pemeriksaan per bulan

- **TST-058-1:** Given ST elektronik sah, When petugas di tempat tujuan memindai kodenya, Then tampil Sah beserta nomor dan jabatan penanda tangannya tanpa nama pelaksana.
- **TST-058-2:** Given ST sudah dicabut, When kodenya dipindai, Then tampil Dicabut.

### REQ-059 Kembali ke kertas

Sistem HARUS mengizinkan operator mengalihkan dokumen yang belum ditandatangani ke jalur kertas dengan alasan.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase dokumen yang dialihkan

- **TST-059-1:** Given layanan BSrE tidak dapat dihubungi dan petugas harus berangkat, When operator mengalihkan ST ke kertas dengan alasan, Then bentuk cetaknya tersedia dengan nomor yang sama.
- **TST-059-2:** Given ST sudah ditandatangani elektronik, When operator mencoba mengalihkannya, Then sistem menolak.

## CAP-14 Naskah dan arsip lewat SRIKANDI

Slice E2.

### REQ-052 Jalur naskah per lembaga

Sistem HARUS menerbitkan setiap naskah lewat satu jalur yang berlaku bagi lembaganya, yaitu kertas, TTE lewat SSK, atau SRIKANDI.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah naskah menurut jalur

- **TST-052-1:** Given puskesmas memakai jalur TTE dan dinas memakai jalur kertas, When ST puskesmas disetujui, Then yang diminta adalah tanda tangan elektronik kepala puskesmas.
- **TST-052-2:** Given jalur diganti saat sebuah ST sudah bernomor, When ST itu diselesaikan, Then ia tetap memakai jalur lamanya.

### REQ-060 Naskah diterbitkan di SRIKANDI

Sistem HARUS mencatat nomor dan tanggal naskah dari SRIKANDI ke buku nomor tanpa mengambil nomor sendiri.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol nomor ganda antara kedua sistem

- **TST-060-1:** Given lembaga memakai jalur SRIKANDI dan ST disetujui, When operator memasukkan nomor yang diberikan SRIKANDI, Then nomor itu tercatat dan pencacah SSK tidak bergerak.
- **TST-060-2:** Given nomor itu sudah tercatat untuk ST lain, When operator menyimpannya, Then sistem menolak dan menyebut ST pemiliknya.

### REQ-061 Paket naskah untuk SRIKANDI

Sistem HARUS menyediakan paket berisi isian naskah dan berkasnya agar operator tidak mengetik ulang di SRIKANDI.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** median lama memasukkan satu naskah

- **TST-061-1:** Given ST menunggu di antrean SRIKANDI, When operator membuka paketnya, Then perihal, klasifikasi, tujuan, dan isi dapat disalin satu per satu.
- **TST-061-2:** Given kode klasifikasi lembaga belum diisi, When paket dibuka, Then kekurangannya disebut sebelum operator mulai menyalin.

### REQ-062 Naskah SSK didaftarkan sebagai arsip

Sistem HARUS mempertahankan setiap naskah bertanda tangan elektronik di antrean arsip sampai nomor registrasi SRIKANDI-nya tercatat.

- **Persona:** PSN-05
- **Prioritas:** Must
- **Ukuran keberhasilan:** umur antrean terlama

- **TST-062-1:** Given ST ditandatangani lewat SSK, When tanda tangannya diverifikasi, Then ia muncul di antrean arsip.
- **TST-062-2:** Given tiga naskah belum terdaftar lebih dari tujuh hari, When operator membuka Beranda, Then ketiganya tampil sebagai tugas.

### REQ-063 Pengiriman otomatis tanpa ganda

Sistem HARUS mengirim satu naskah paling banyak satu kali ke antarmuka SRIKANDI walaupun pengirimannya diulang.

- **Persona:** PSN-05
- **Prioritas:** Should
- **Ukuran keberhasilan:** nol naskah ganda di SRIKANDI

- **TST-063-1:** Given pengiriman terputus sebelum jawaban diterima, When pekerja mengulangnya, Then ia mencari kiriman sebelumnya lebih dulu dan tidak membuat naskah kedua.
- **TST-063-2:** Given antarmuka SRIKANDI belum disediakan untuk daerah, When lembaga memilih pengiriman otomatis, Then pilihan itu ditolak dan jalur manual tetap berlaku.

## CAP-15 Buku tamu di setiap unit

Slice T1.

### REQ-064 Titik buku tamu di setiap unit

Sistem HARUS mengizinkan admin lembaga membuat titik buku tamu pada unit mana pun dalam lembaganya, dari dinas sampai pustu.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah unit yang memiliki titik buku tamu aktif

- **TST-064-1:** Given admin puskesmas memilih Pustu Desa Contoh 1, When ia menyimpan titik Ruang tunggu pustu, Then titik itu tampil di daftar titik puskesmasnya dengan kode QR versi 1.
- **TST-064-2:** Given admin puskesmas memilih unit milik dinas, When ia menyimpan titik, Then sistem menolak karena unit itu di luar lembaganya.

### REQ-065 Petugas mencatat tamu

Sistem HARUS menyimpan setiap kunjungan dengan nama tamu, instansi atau asal, jabatan bila ada, nomor HP atau WA, keperluan, pejabat atau pegawai yang dituju, dan waktu datang, lalu memberinya nomor urut harian per titik.

- **Persona:** PSN-10
- **Prioritas:** Must
- **Ukuran keberhasilan:** median lama mencatat satu tamu

- **TST-065-1:** Given petugas lobi dinas mengisi semua isian wajib untuk Tamu Contoh 01, When ia menyimpan, Then kunjungan berstatus di lokasi tampil dengan nomor urut berikutnya dan waktu datang dari jam server.
- **TST-065-2:** Given isian pejabat atau pegawai yang dituju kosong, When ia menyimpan, Then penyimpanan ditolak dan isian itu ditandai.

### REQ-066 Waktu pulang

Sistem HARUS mencatat waktu pulang sekali per kunjungan dan menandai kunjungan yang belum pulang saat titik ditutup sebagai pulang tidak tercatat.

- **Persona:** PSN-10
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase kunjungan dengan waktu pulang tercatat

- **TST-066-1:** Given Tamu Contoh 01 masih di lokasi, When petugas menekan Pulang, Then waktu pulang terisi dan status menjadi selesai.
- **TST-066-2:** Given kunjungan sudah selesai, When tamu menekan Saya sudah pulang dari tanda terimanya, Then sistem menolak dan waktu pulang pertama tidak berubah.

### REQ-067 Mengisi sendiri lewat kode QR

Sistem HARUS menyediakan formulir tamu tanpa akun dari kode QR titik selama pengisian mandiri titik itu aktif dan berada dalam jam pengisiannya.

- **Persona:** PSN-11
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase kunjungan yang diisi lewat QR

- **TST-067-1:** Given titik Ruang Bidang Contoh A mengaktifkan QR tanpa kata sandi, When tamu memindai kodenya dan mengisi formulir, Then tamu menerima tanda terima bernomor dan petugas melihat kunjungan itu dengan saluran QR.
- **TST-067-2:** Given admin mematikan pengisian mandiri titik itu atau mengganti kodenya, When tamu memindai kode lama, Then tampil Pengisian mandiri sedang ditutup atau kode tidak dikenal, tanpa formulir.

### REQ-068 Kata sandi titik dapat diaktifkan atau dimatikan

Sistem HARUS meminta kata sandi titik sebelum formulir tamu tampil bila admin mengaktifkannya, dan tidak memintanya bila admin mematikannya.

- **Persona:** PSN-06
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah percobaan kata sandi yang ditolak per titik per minggu

- **TST-068-1:** Given kata sandi titik lobi dinas aktif, When tamu memasukkan kata sandi yang salah, Then formulir tidak tampil dan sisa percobaan tidak disebutkan.
- **TST-068-2:** Given admin mematikan kata sandi titik itu, When tamu memindai kode QR yang sama, Then formulir langsung tampil tanpa langkah kata sandi.

### REQ-069 Tanda tangan tamu

Sistem HARUS menyimpan tanda tangan tamu sebagai berkas privat terpisah dari baris kunjungan dan mewajibkannya bila titik mengaturnya wajib.

- **Persona:** PSN-11
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase kunjungan bertanda tangan

- **TST-069-1:** Given titik mewajibkan tanda tangan, When tamu menggoreskan tanda tangan dan menyimpan, Then kunjungan bertanda Ada tanda tangan dan berkasnya tidak terbuka lewat alamat publik.
- **TST-069-2:** Given titik mewajibkan tanda tangan dan kotak tanda tangan kosong, When tamu menyimpan, Then penyimpanan ditolak dan kotak tanda tangan ditandai.

### REQ-070 Pegawai yang dituju mengetahui tamunya

Sistem HARUS menampilkan kepada pegawai yang dituju hanya kunjungan yang menyebut dirinya, tanpa nomor HP dan tanda tangan.

- **Persona:** PSN-01
- **Prioritas:** Should
- **Ukuran keberhasilan:** lama dari tamu datang sampai dibuka pegawai yang dituju

- **TST-070-1:** Given Tamu Contoh 01 menuju Pejabat Contoh 01, When Pejabat Contoh 01 membuka Beranda, Then kunjungan itu tampil dengan nama, instansi, dan keperluan, tanpa nomor HP.
- **TST-070-2:** Given kunjungan lain menuju Pegawai Contoh 03, When Pejabat Contoh 01 yang tidak memegang peran petugas membuka alamat kunjungan itu, Then sistem menjawab Data tidak ditemukan.

### REQ-071 Rekap dan cetak buku tamu

Sistem HARUS mencetak buku tamu dengan kolom No., Hari/Tanggal, Waktu Datang, Nama Tamu, Instansi/Asal, Jabatan, Nomor HP/WA, Keperluan/Kegiatan, Pejabat/Pegawai yang Dituju, Waktu Pulang, dan Tanda Tangan menurut urutan itu.

- **Persona:** PSN-02
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah buku tamu kertas yang masih dipakai

- **TST-071-1:** Given 42 kunjungan pada 1 sampai 5 Februari 2027, When kepala bidang membuka rekap, Then tampil jumlah per hari, per unit, dan per jenis keperluan tanpa nama tamu.
- **TST-071-2:** Given pengekspor tidak memegang izin kontak tamu, When ia meminta ekspor dengan nomor HP utuh, Then permintaan ditolak dan ekspor dengan nomor disamarkan tetap tersedia.

### REQ-072 Data pribadi tamu seperlunya

Sistem HARUS mensyaratkan persetujuan atas pemberitahuan privasi sebelum kunjungan tersimpan dan menyamarkan nomor HP di setiap daftar, rekap, dan pemberitahuan.

- **Persona:** PSN-07
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol nomor HP utuh di log, peristiwa, dan daftar

- **TST-072-1:** Given tamu tidak mencentang pemberitahuan privasi, When ia menyimpan formulir, Then penyimpanan ditolak dan pemberitahuan itu ditandai.
- **TST-072-2:** Given petugas membuka daftar hari ini, When ia membaca kolom nomor HP, Then tampil empat angka depan dan empat angka belakang saja, dan nomor utuh hanya tampil di rincian dengan izin kontak yang tercatat di jejak audit.

### REQ-073 Koreksi dan pembatalan beralasan

Sistem HARUS menyimpan alasan dan nilai lama setiap koreksi atau pembatalan kunjungan tanpa menghapus baris dan tanpa memakai ulang nomor urutnya.

- **Persona:** PSN-10
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah koreksi per 100 kunjungan

- **TST-073-1:** Given nama instansi salah ketik, When petugas mengoreksinya dengan alasan, Then nilai baru tampil dan riwayat menyebut nilai lama, alasan, petugas, dan waktunya.
- **TST-073-2:** Given isian ganda dari QR, When petugas membatalkannya tanpa alasan, Then sistem menolak; dengan alasan, kunjungan berstatus dibatalkan dan nomornya tetap terpakai.

### REQ-074 Foto tamu wajib untuk setiap kunjungan

Sistem HARUS menolak menyimpan kunjungan yang tidak membawa foto tamu, baik yang dicatat petugas (foto diambil petugas di meja) maupun yang diisi tamu lewat kode QR (foto diri yang diambil tamu di ponselnya), serta menyimpan foto itu sebagai berkas privat terpisah dari baris kunjungan.

- **Persona:** PSN-10
- **Prioritas:** Must
- **Ukuran keberhasilan:** persentase kunjungan yang memiliki foto

- **TST-074-1:** Given petugas lobi dinas mengisi semua isian Tamu Contoh 01 tetapi belum mengambil foto, When ia menyimpan, Then penyimpanan ditolak, kotak foto ditandai Foto wajib, dan tidak ada nomor urut yang terpakai.
- **TST-074-2:** Given Tamu Contoh 02 memindai kode QR dan menolak izin kamera atau ponselnya tidak punya kamera, When ia menekan Kirim, Then formulir menyatakan bahwa foto wajib dan tamu tidak dapat mengisi buku tamu lewat QR, dan tamu diarahkan menemui petugas.
- **TST-074-3:** Given petugas atau tamu QR mengambil foto lalu menyimpan, When kunjungan tersimpan, Then foto tersimpan sebagai berkas privat yang tidak terbuka lewat alamat publik, dan kunjungan bertanda Ada foto.
- **TST-074-4:** Given kamera perangkat petugas tidak dapat dipakai, When petugas mencoba mencatat tamu di titik itu, Then kunjungan tidak dapat disimpan sampai foto diambil, dan sistem tidak menyediakan jalur tanpa foto.

### REQ-075 Foto tamu hanya terlihat oleh yang berkepentingan dan pembukaannya tercatat

Sistem HARUS hanya memperlihatkan foto tamu kepada petugas buku tamu di titiknya, auditor, dan pegawai yang dituju pada kunjungan itu, tidak pernah memuatnya di daftar, rekap, cetakan bawaan, ekspor, atau isi pemberitahuan, dan mencatat setiap pembukaannya di jejak audit.

- **Persona:** PSN-01
- **Prioritas:** Must
- **Ukuran keberhasilan:** nol foto terbuka di luar tiga peran itu, dan nol pembukaan tanpa catatan audit

- **TST-075-1:** Given Tamu Contoh 01 menuju Pejabat Contoh 01, When Pejabat Contoh 01 membuka foto kunjungan itu, Then foto tampil dan pembukaannya tercatat di jejak audit dengan pembuka dan waktunya.
- **TST-075-2:** Given kepala bidang atau admin lembaga membuka kunjungan yang tidak menyebut dirinya, When ia meminta foto kunjungan itu, Then sistem menolak dan foto tidak terkirim.
- **TST-075-3:** Given petugas membuka daftar hari ini, rekap, cetakan buku tamu, atau ekspor, When ia membaca hasilnya, Then tidak ada foto di dalamnya, hanya tanda Ada foto pada rincian.
- **TST-075-4:** Given pegawai yang dituju membuka rincian kunjungan, When ia membaca kolom kontak, Then nomor HP tetap disamarkan, tanda tangan tidak tampil, dan hanya fotonya yang dapat ia buka.

### REQ-076 Foto tamu dihapus lebih dulu daripada data kunjungan lain

Sistem HARUS menghapus gambar foto tamu lebih dulu daripada nomor HP dan tanda tangan, dan menghapus keduanya lebih dulu daripada baris kunjungan, sesuai masa simpan yang ditetapkan pemilik.

- **Persona:** PSN-11
- **Prioritas:** Must
- **Ukuran keberhasilan:** jumlah foto yang melewati masa simpannya

- **TST-076-1:** Given pemilik sudah menetapkan masa simpan foto dan penghapusan otomatis dinyalakan, When foto sebuah kunjungan melewati masa simpannya, Then gambarnya terhapus dari penyimpanan dan rincian kunjungan menyebut Foto sudah dihapus, sedangkan baris kunjungan, nomor HP, dan tanda tangan masih ada.
- **TST-076-2:** Given masa simpan foto masih (ditetapkan pemilik; belum ditetapkan), When pekerja retensi berjalan, Then tidak ada foto yang dihapus otomatis dan foto tetap dapat dibuka oleh ketiga peran yang berhak.
