# Penerapan SSK di server Docker bersama

## Metadata

- Version: `v0.12.10`
- Last updated: `2026-12-25`
- Changeset: `Bagian 14: kebutuhan ekspor pada lima tahun data, dan migrasi yang harus menunggu ekspor selesai (REQ-036, #314). Sebelumnya: Bagian 14: ekspor yang dihentikan menghapus foldernya, apa yang terjadi bila tidak bisa, dan ekspor yang dilewati (REQ-036, #312). Sebelumnya: Catatan produksi: kompilasi JIT di PostgreSQL (NFR-01, #307). Sebelumnya: Bagian 13: layar surat menyebut hasil pemeriksaannya; bagian 13 sampai 15: pindaian surat yang dicabut tidak ditunggu (REQ-027, #290). Sebelumnya: Bagian 13: pindaian ST yang bersih juga mengubah status surat tugasnya (REQ-027, #288). Sebelumnya: Bagian 14: ekspor keluar format versi 4 memuat gambar logo kop surat (REQ-080). Sebelumnya: Bagian 14: ekspor keluar format versi 3 memuat daftar sumber dana dan kode rekening (REQ-079). Sebelumnya: Langkah 3: akibat MFA yang tidak menyala sejak REQ-077 (OD-11). Sebelumnya: Bagian 13 langkah 2: batas umur tanda tangan pemindai 7 hari (OD-26). Sebelumnya: Langkah 3: dua variabel MFA wajib diisi, dan kuncinya disimpan di luar cadangan basis data (OD-11). Sebelumnya: Bagian 12: pindaian di bucket privat Cloudflare R2 lewat override compose dengan dua pasang kunci, dan perintah pembuktiannya; belum dipasang (ADR-SSK-0015). Sebelumnya: Bagian 13: pemindai clamd punya adaptor, override compose, dan langkah pasang; belum dipasang (ADR-SSK-0008). Sebelumnya: Bagian 14: ekspor keluar dengan peran basis data sendiri, biaya dan NIP lengkap ikut, langkah operator baru (ADR-SSK-0016). Sebelumnya: Bagian 8 dan Keadaan sekarang: bootstrap unit pertama (S1/26) dan rujukan ke runbook operasi. Sebelumnya: Bagian 15: metrik dan peringatan (S1/25), pekerjaan ssk:metrics:check, pemeriksa umur cadangan, langkah operator tanpa saluran peringatan. Sebelumnya: Bagian 14: ekspor keluar (S1/24), perintah manual, isi folder, langkah operator, OD-27. Sebelumnya: Bagian 13: pemindaian berkas unggahan (S1/21), port pemindai dengan adaptor yang gagal tertutup, pekerjaan manual, langkah pemilik untuk memilih dan memasang produk (OD-26); tanpa perubahan pada compose. Sebelumnya: Bagian 12: penyimpanan privat untuk pindaian bertanda tangan (S1/20), langkah pemilik dan operator; tanpa perubahan pada compose. Sebelumnya: Produksi dibuka untuk semua pengguna setelah S1 dan latihan pemulihan cadangan luar-host, tanpa menunggu Gerbang 15 (ADR-SSK-0014). Sebelumnya: Traefik bersama kini memercayai rentang IP Cloudflare; ukur ulang sesuai harapan dan staging memakai TRUSTED_PROXY_HOP_COUNT=2. Sebelumnya: IP klien diukur, hanya IP edge Cloudflare yang sampai (keputusan pemilik: Traefik memercayai Cloudflare).`

Dokumen ini menjelaskan cara memasang SSK sebagai **stack docker compose mandiri** di sebuah server Docker bersama yang sudah menjalankan Traefik (dikelola Coolify). Dua lingkungan, masing-masing stack sendiri dan direktori sendiri:

- **Staging**, `https://ssk-staging.dinkes.top`, data sintetis, dinyalakan lebih dulu.
- **Produksi**, `https://ssk.dinkes.top`, disiapkan sama. Menurut [ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md) (keputusan pemilik 17 Desember 2026), produksi dibuka untuk semua pengguna setelah slice S1 selesai, tanpa menunggu Gerbang 15, tetapi **hanya setelah** cadangan luar-host dibuat dan satu latihan pemulihan berhasil.

**Keadaan sekarang:** staging berjalan sejak 17 Desember 2026 di `https://ssk-staging.dinkes.top` dengan platform dasar template dan satu tenant sintetis. Produksi belum dipasang. Keadaan kode SSK ada di [status.md](status.md); urutan kerja operator ada di [runbook-operasi.md](runbook-operasi.md).

## Berkas yang dipakai

- `compose.production.yaml`: templat topologi (PostgreSQL, `migrate`, `cms`, `jobs`, layanan cadangan). Tidak diubah untuk SSK.
- `ops/ssk/traefik.override.yaml`: override kecil. Memasang `cms` di jaringan Traefik, menambah label, dan memberi nama wadah, volume, dan proyek per lingkungan agar dua stack tidak bertabrakan.
- `ops/ssk/clamav.override.yaml` dengan `ops/ssk/clamd.conf` dan `ops/ssk/freshclam.conf`: pemindai berkas unggahan (bagian 13). Belum dipakai di server mana pun.
- `ops/ssk/staging.env.example` dan `ops/ssk/production.env.example`: contoh variabel tingkat compose. Rahasia hanya berupa penanda.
- `apps/cms/.env.example`: contoh konfigurasi aplikasi. Tidak diubah.

Uji `tests/ssk-deploy-compose.test.mjs` menjaga isi override dan kedua contoh env.

## Aturan server bersama

Server ini juga menjalankan stack lain. Aturan berikut berlaku untuk semua langkah:

- Setiap perintah compose memakai `-p <nama-project>` (`ssk-staging` atau `ssk-prod`). Nama itu juga dipin lewat `name:` di override.
- **Jangan pernah memakai `--remove-orphans`.** Opsi itu pernah menghapus container stack lain di server bersama.
- Jangan menyentuh container, jaringan, atau volume milik stack lain. Jaringan `coolify` milik server, bukan milik SSK.
- Tidak ada `ports:` di stack ini. Satu-satunya pintu masuk adalah Traefik.
- Rahasia dibuat di server dan tidak pernah dicetak, disalin ke obrolan, atau di-commit.

Di bawah ini `<direktori-stack>` adalah direktori terpisah per lingkungan, dan `<lingkungan>` adalah `staging` atau `production`. Variabel `P` memegang nama project:

```bash
P=ssk-staging   # atau ssk-prod
F="-f compose.production.yaml -f ops/ssk/traefik.override.yaml"
# dipakai di bawah sebagai: docker compose -p "$P" $F <perintah>
```

Sejak pemindai dipasang (bagian 13), `F` memuat juga `-f ops/ssk/clamav.override.yaml`. Tanpa berkas itu pekerjaan pemindaian berjalan tanpa pemindai dan semua berkas ditahan. Sejak bucket pindaian dipakai (bagian 12), `F` memuat juga `-f ops/ssk/object-store.override.yaml`. Tanpa berkas itu unggah dan unduh pindaian menjawab `503`.

## 0. Prasyarat

- **Pelaku:** pemilik.
- **Staging:** kapasitas server cukup untuk satu stack tambahan (PostgreSQL, `cms`, satu proses `jobs` sesekali). Ukur dulu: `df -h`, `free -h`, `docker system df`.
- **Produksi, tambahan:** cadangan luar-host sudah dibuat dan satu latihan pemulihan berhasil (langkah 9). Gerbang 9 dan Gerbang 15 tidak lagi menahan produksi menurut [ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md); keduanya tetap tercatat belum lolos sampai butirnya terbukti.
- **Cek:** `docker network ls` memuat jaringan `coolify`.
- **Mundur:** tidak ada yang berubah pada langkah ini.

## 1. DNS dan sertifikat

- **Pelaku:** pemilik, di Cloudflare. Agen tidak membuat catatan DNS.
- **Tindakan:** buat catatan A yang di-proxy untuk `ssk-staging` (dan, saat waktunya, `ssk`) di zona `dinkes.top`, mengarah ke origin yang sama dengan subdomain dinkes.top lain di server ini.
- **Sertifikat:** dibuat Traefik otomatis lewat DNS-01, sehingga tidak bergantung pada catatan di atas yang sudah menyala.
- **Cek:** `dig +short ssk-staging.dinkes.top` menjawab alamat Cloudflare. Mode SSL/TLS Cloudflare harus `Full (strict)`; mode `Flexible` membuat pengalihan HTTP ke HTTPS berputar tanpa henti.
- **Mundur:** hapus catatan A.

## 2. Direktori stack dan clone pada commit tertentu

- **Pelaku:** operator server, atas instruksi pemilik.
- **Tindakan:** satu direktori per lingkungan, masing-masing berisi clone sendiri pada commit yang dicatat.

```bash
git clone https://github.com/ahliweb/satusehatkobar.git <direktori-stack>
cd <direktori-stack>
git checkout --detach <commit-yang-dicatat>
git rev-parse HEAD
```

- **Izin skrip inisialisasi PostgreSQL.** Bila clone dibuat dengan `umask 077`, wadah PostgreSQL tidak dapat membaca `docker/postgres-init` yang di-bind-mount, sehingga peran basis data tidak dibuat. Buka izin baca untuk direktori itu saja: `chmod 755 docker docker/postgres-init && chmod 644 docker/postgres-init/*`. Skrip itu milik repo publik, bukan rahasia.
- **Cek:** `git rev-parse HEAD` sama dengan commit yang dicatat di isu penerapan.
- **Mundur:** `git checkout --detach <commit-sebelumnya>`.

## 3. Rahasia

- **Pelaku:** operator server. Nilai tidak pernah dicetak.
- **Dua berkas, keduanya git-ignored, keduanya hanya ada di server:**
  - `.env` di akar clone, dari contoh lingkungan: `cp ops/ssk/staging.env.example .env` (atau `production.env.example`). Berisi variabel tingkat compose.
  - berkas `.env` di direktori `apps/cms`, dari `apps/cms/.env.example`. Berisi konfigurasi aplikasi.
- **Membuat nilai tanpa mencetaknya.** Contoh satu nilai ke berkas dengan izin sempit; ulangi per rahasia, lalu tempel ke berkas env dengan penyunting yang tidak menggema (jangan `echo`, jangan `cat`):

```bash
umask 077
openssl rand -base64 36 > /dev/shm/ssk-secret-1
```

Hapus berkas sementara itu setelah dipakai. Untuk membandingkan nilai, bandingkan hash dan lihat hanya "sama" atau "beda".

- **Variabel tingkat compose wajib** (sumber: `${...:?}` di `compose.production.yaml` dan override): `COMPOSE_PROJECT_NAME`, `SSK_HOST`, `SSK_ROUTER`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `AWCMS_APP_PASSWORD`, `AWCMS_WORKER_PASSWORD`, `AWCMS_SETUP_PASSWORD`, `DATABASE_URL`, `WORKER_DATABASE_URL`, `SETUP_DATABASE_URL`, `SITE_URL`, `AWCMS_API_URL`, `PUBLIC_AWCMS_ORIGIN`, `OFFSITE_SSH_TARGET`. Compose memeriksa semuanya pada setiap perintah, termasuk yang tidak dipakai SSK (storefront dan salinan luar-host); isi dengan nilai yang berbentuk benar.
- **Variabel aplikasi di berkas `.env` direktori `apps/cms`** (nama saja; sumber `apps/cms/.env.example` dan [deployment.md](../deployment.md)):
  - `APP_ENV=production` dan `APP_URL` sama dengan `https://<SSK_HOST>`. `APP_URL` membentuk alamat balik login; yang salah merusak login.
  - **Host setiap DSN adalah wadah basis data stack itu sendiri, `<nama-project>-postgres`** (mis. `ssk-staging-postgres`), bukan nama layanan `postgres`. `cms` juga tersambung ke jaringan Traefik bersama, dan di sana `postgres` menunjuk basis data layanan lain; dengan host yang salah, `cms` gagal masuk dan setiap rute yang memakai basis data menjawab 404.
  - `DATABASE_URL` dengan peran `awcms_app`, **bukan** pemilik atau superuser. `WORKER_DATABASE_URL` dengan peran `awcms_worker`. Biarkan `SETUP_DATABASE_URL` kosong di berkas itu (celah yang dicatat di [deployment.md](../deployment.md), bagian "A known gap").
  - `AUTH_IP_HASH_SECRET` dan `IDEMPOTENCY_HMAC_SECRET` (minimal 32 karakter; tanpa yang kedua mutasi idempoten ditolak).
  - `AUTH_COOKIE_SECURE=true`.
  - `AUTH_MFA_ENABLED=true` dan `AUTH_MFA_SECRET_ENCRYPTION_KEY` (32 byte base64, misalnya `openssl rand -base64 32`). Contoh bawaannya `false`. Tanpa keduanya tidak seorang pun dapat mendaftarkan faktor kedua, padahal menetapkan atau mengakhiri pejabat, menerbitkan alur, menerbitkan templat, dan mencabut dokumen hanya diterima dari sesi yang baru saja membuktikan faktor kedua. Lembaga itu lalu tidak dapat disiapkan: pejabat tidak dapat ditetapkan, dan alur serta templat tidak dapat diterbitkan. Sejak REQ-077 akibatnya lebih luas: setiap izin yang hanya dipegang pejabat atau admin lembaga (antrean persetujuan, keputusan, unit, alur, templat) ditolak dengan `403 MFA_ENROLMENT_REQUIRED` bagi akun tanpa faktor terdaftar, dan `security:readiness` gagal selama variabel pertama bukan `true`. `config:validate` menolak kunci yang kosong atau bukan 32 byte selama variabel pertama `true`.
  - **Simpan kunci MFA bersama rahasia produksi lain, di luar cadangan basis data.** Rahasia TOTP disimpan terenkripsi dengan kunci itu, dan kuncinya tunggal, tanpa rotasi. Basis data yang dipulihkan ke server dengan kunci lain membuat kode autentikator setiap akun tidak dapat diperiksa; yang tersisa kode pemulihan milik pengguna dan pengaturan ulang faktor oleh pemegang izin `identity_access.mfa_admin.reset`.
  - `TRUSTED_PROXY_ENABLED=true` karena aplikasi di belakang Traefik dan Cloudflare. `TRUSTED_PROXY_HOP_COUNT=2`, karena Traefik bersama memercayai rentang IP Cloudflare (staging sejak 17 Desember 2026). Alasannya dan cara mengukurnya ada di bagian 11.
- **Cek:** `ls -la .env apps/cms` menunjukkan kedua berkas `.env` berizin `-rw-------`; `git status --short` tidak memuat keduanya.
- **Mundur:** hapus berkas. Rotasi rahasia adalah pekerjaan pemilik.

## 4. Build image di server

- **Pelaku:** operator server.
- **Perintah:**

```bash
docker compose -p "$P" $F --profile migrate build cms migrate
```

`migrate`, `jobs`, `jobs-app`, `jobs-dedicated` memakai satu image `jobs` (nama dari `AWCMS_ONE_CMS_JOBS_IMAGE`), jadi membangun `migrate` sudah cukup. Nama image berbeda per lingkungan, sehingga build staging tidak menimpa image produksi.

- **Cek:** `docker image ls | grep ssk/` memuat `ssk/cms:<lingkungan>` dan `ssk/cms-jobs:<lingkungan>`.
- **Mundur:** `docker image rm ssk/cms:<lingkungan>` tanpa `-f`, dan hanya image buatan stack ini.
- **Dilewati:** build `storefront`. SSK tidak memakainya.

## 5. Migrasi

- **Pelaku:** operator server.
- **Urutan:** (a) nyalakan PostgreSQL; (b) jalankan `migrate`.

```bash
docker compose -p "$P" $F up -d postgres
docker compose -p "$P" $F ps postgres      # tunggu healthy
docker compose -p "$P" $F --profile migrate run --rm migrate
```

- **Model dua peran basis data:** skrip inisialisasi PostgreSQL mengaktifkan peran `awcms_app`, `awcms_worker`, dan `awcms_setup` hanya saat volume masih kosong. `migrate` memakai DSN pemilik (`SETUP_DATABASE_URL`); `cms` hanya memakai `awcms_app` (lihat [deployment.md](../deployment.md), "The two-role database model").
- **Bila langkah ini dijalankan dari skrip yang dikirim lewat stdin** (mis. `ssh host 'bash -s' < skrip.sh`), `docker compose run` ikut membaca stdin dan menelan sisa skrip. Simpan skrip sebagai berkas di server, atau tambahkan `</dev/null` pada perintah `run`.
- **Cek:** `migrate` keluar dengan status 0; `docker compose -p "$P" $F logs --no-color --tail 20 migrate` tidak memuat galat.
- **Mundur:** migrasi SSK harus menambah saja ([system-design.md](system-design.md), bagian 8). Bila gagal di tengah, berhenti dan laporkan; pemulihan dari cadangan adalah keputusan pemilik.

## 6. Menyalakan

- **Pelaku:** operator server.

```bash
docker compose -p "$P" $F up -d postgres cms
docker compose -p "$P" $F ps
```

- **`jobs` bukan layanan yang menyala terus.** Ia dijalankan terjadwal, satu target per jalan (langkah 9). SSK belum punya pekerjaan terjadwal sendiri.
- **Jangan** memakai `--remove-orphans`, `down -v` di server bersama, atau `up` tanpa `-p`.
- **Cek:** `cms` berstatus `healthy`.
- **Mundur:** `docker compose -p "$P" $F stop cms`.

## 7. Cek kesehatan

- **Dari server.** `cms` tidak menerbitkan port, jadi periksa dari dalam wadahnya:

```bash
docker compose -p "$P" $F exec -T cms bun -e "fetch('http://localhost:4321/api/v1/health').then(r=>console.log(r.status)).catch(()=>process.exit(1))"
```

Hasil yang benar: `200`. Ini pertanyaan yang sama dengan pemeriksaan kesehatan wadah.

- **Dari luar:**

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://ssk-staging.dinkes.top/api/v1/health
curl -sSI http://ssk-staging.dinkes.top/ | head -n 3
```

Yang pertama `200`. Yang kedua menjawab `301` ke alamat `https://`.

- **Mundur bila gagal:** `docker compose -p "$P" $F logs --no-color --tail 50 cms`. Periksa bahwa `docker network inspect coolify` memuat wadah `cms` stack ini.

## 8. Data awal staging

- Tidak ada seed data SSK. **Dilewati:** `bun run db:seed:cms` adalah seed toko dan profil landing dari template dan tidak dipakai untuk SSK. Unit pertama (dinas, UPTD, puskesmas) dan admin lembaga pertama dibuat dengan `bun run ssk:bootstrap` dari rencana milik operator, setelah tenant dan pemilik awal ada: [runbook-operasi.md](runbook-operasi.md) bagian 5.
- Tenant dan pemilik awal dibuat lewat `POST /api/v1/setup/initialize`, jalur yang sama dengan skrip seed template ([deployment.md](../deployment.md), "Local database"). **Endpoint itu terbuka tanpa login sampai dipakai sekali**, jadi jangan biarkan ia terjangkau publik sebelum tenant ada:
  1. Nyalakan `cms` pertama kali dengan `SSK_HOST` berisi nama yang tidak punya catatan DNS (mis. `ssk-staging-init.dinkes.top`).
  2. Panggil endpoint dari dalam server: `docker exec -i <nama-project>-cms bun -e '<skrip fetch ke http://localhost:4321/api/v1/setup/initialize>'`, dengan kata sandi pemilik dibaca dari berkas berizin 600 lewat stdin (tidak pernah di argumen atau keluaran).
  3. Pastikan `GET /api/v1/setup/status` menjawab `locked: true`.
  4. Baru ganti `SSK_HOST` ke alamat sebenarnya dan jalankan `docker compose -p "$P" $F up -d cms`.
- Kata sandi pemilik staging disimpan di `.secrets/` direktori stack, berizin 600, dan diserahkan ke pemilik lewat jalur di luar repo. Data staging selalu sintetis: "Pegawai Contoh 01", nomor berawalan `99`, nomor dokumen berawalan `CONTOH/`, tanpa data pasien.
- Modul template yang tidak dipakai SSK dinonaktifkan per tenant mengikuti [modul-tenant.md](modul-tenant.md).
- **Mundur:** tenant staging dapat dibuang bersama volume stack staging (lihat langkah 10).

## 9. Cadangan

- **Pelaku:** operator server menjalankan; **pembuatan dan pengunggahan cadangan luar-host adalah pekerjaan pemilik**.
- Skrip pembungkus `ops/run-backup-compose.sh` dan `ops/run-job-compose.sh` hanya menerima **satu** berkas compose lewat `COMPOSE_FILE`, sehingga tidak memuat override SSK. Padahal override itulah yang membuat nama volume cadangan berbeda per stack. Karena itu di SSK panggil compose langsung:

```bash
docker compose -p "$P" $F --profile backup run --rm backup
docker compose -p "$P" $F --profile offsite-copy run --rm offsite-copy
docker compose -p "$P" $F --profile restore-drill run --rm restore-drill
```

- Rahasia cadangan (`.secrets/backup-age-recipients.txt`, `.secrets/backup-hmac.key`, `.secrets/restore-age-identity.key`, `.secrets/offsite-ssh-key`) dibuat sesuai [deployment.md](../deployment.md), bagian "Backup assurance". Kunci identitas pemulihan (privat) tidak disimpan di server yang sama.
- Contoh jadwal (crontab pengguna di server, jam UTC; jam bawaan template, 02.00 UTC, jatuh pada jam kerja WIB). Usulan di [system-design.md](system-design.md) bagian 8, 18.00 UTC dan seterusnya, menunggu keputusan pemilik:

```cron
0 18 * * *  cd <direktori-stack> && docker compose -p ssk-prod -f compose.production.yaml -f ops/ssk/traefik.override.yaml --profile backup run --rm backup
15 18 * * * cd <direktori-stack> && docker compose -p ssk-prod -f compose.production.yaml -f ops/ssk/traefik.override.yaml --profile offsite-copy run --rm offsite-copy
0 19 * * 0  cd <direktori-stack> && docker compose -p ssk-prod -f compose.production.yaml -f ops/ssk/traefik.override.yaml --profile restore-drill run --rm restore-drill
```

Pola dasarnya ada di `ops/awcms-one-backup.crontab`. Untuk pekerjaan terjadwal modul, pilih layanan yang benar dengan `AWCMS_RUN_JOB_PRINT_SERVICE=1 ops/run-job-compose.sh <target>` (mencetak `jobs`, `jobs-app`, atau `jobs-dedicated`), lalu jalankan `docker compose -p "$P" $F --profile <layanan> run --rm <layanan> bun run <target>`.

- **Cek:** `restore-drill` keluar dengan status 0 dan menambah bukti di volume cadangan. Untuk produksi, latihan itu harus berhasil sebelum Gerbang 15.
- **Mundur:** tidak ada yang berubah pada data hidup; `restore-drill` tidak bisa menyentuh basis data hidup.

## 10. Rollback dan pembongkaran

- **Kembali ke versi sebelumnya (tanpa migrasi baru):** `git checkout --detach <commit-sebelumnya>`, ulangi langkah 4, lalu `docker compose -p "$P" $F up -d cms`. Bila migrasi sudah berjalan, berhenti dan pemilik memutuskan.
- **Menghentikan stack ini saja:** `docker compose -p "$P" $F down`. Perintah itu hanya menyentuh project itu sendiri, dan volume tetap ada.
- **`-v` hanya bila disengaja**, dan hanya untuk staging: `down -v` menghapus basis data dan cadangan lokal stack itu. Jangan untuk produksi tanpa keputusan pemilik dan cadangan luar-host yang teruji.
- **Jangan** memakai `--remove-orphans`, dan jangan menghapus jaringan `coolify`.

## 11. IP klien di belakang Cloudflare dan Traefik

Pembatasan laju (termasuk batas percobaan login) dan log memakai IP klien dari `X-Forwarded-For`, diambil dari entri ke-`TRUSTED_PROXY_HOP_COUNT` dihitung dari kanan (`apps/cms/src/lib/security/rate-limit.ts`). Nilainya bergantung pada apakah Traefik bersama memercayai Cloudflare.

**Ukuran pertama di staging, 17 Desember 2026.** Wadah penguji sementara dipasang di belakang Traefik pada jalur `/__xff-probe` milik `ssk-staging.dinkes.top`. Wadah itu hanya melaporkan bentuk header: jumlah entri dan jenisnya, tanpa alamat. Wadah dihapus setelah pengukuran.

- **Tanpa `X-Forwarded-For`:** 1 entri, alamat publik yang bukan IP klien (`CF-Connecting-IP` berbeda).
- **Dengan `X-Forwarded-For` palsu, satu atau dua entri:** sama, 1 entri. Entri palsu dibuang.

Artinya Traefik tidak memercayai header dari Cloudflare: Traefik membuang `X-Forwarded-For` yang datang lalu menulis alamat lawan bicaranya, yaitu edge Cloudflare. Header palsu memang tidak bisa dipakai menembus batas laju, tetapi **semua pengguna yang lewat edge Cloudflare yang sama berbagi satu jatah**, dan log mencatat IP Cloudflare. Tidak ada nilai `TRUSTED_PROXY_HOP_COUNT` yang memperbaikinya: dengan `2`, header satu entri dianggap tidak melewati rantai dan aplikasi memakai alamat Traefik, yang lebih buruk. Karena itu nilainya dibiarkan kosong (bawaan 1) sampai Traefik diubah.

**Keputusan pemilik, 17 Desember 2026 (dialog pilihan baku):** Traefik memercayai Cloudflare. Pilihan lain yang tidak dipilih: aplikasi membaca `CF-Connecting-IP` (perlu perubahan di hulu dan origin yang hanya menerima Cloudflare), atau membiarkannya dan menahan Gerbang 15.

Langkah (semuanya sudah dikerjakan untuk staging pada 17 Desember 2026; lihat "Keadaan sekarang" di bawah):

1. Tambahkan `forwardedHeaders.trustedIPs` berisi rentang IP Cloudflare (sumber: `https://www.cloudflare.com/ips/`) pada entrypoint `https` proxy bersama. Simpan lewat konfigurasi proxy milik Coolify, bukan dengan menyunting berkas compose proxy langsung, karena Coolify menulis ulang berkas itu setiap kali menyalakan proxy. Menyalakan ulang proxy adalah operasi layanan: semua aplikasi di host berhenti beberapa detik, jadi pilihannya lewat dialog pemilik. Sesudahnya semua aplikasi di host menerima IP klien asli. Daftar Cloudflare berubah sesekali dan harus dirawat.
2. Ukur ulang dengan wadah penguji yang sama. Hasil yang diharapkan: tanpa header palsu, 2 entri dengan entri kiri sama dengan `CF-Connecting-IP`; dengan header palsu, entri palsu hanya menambah di sebelah kiri, dan entri kedua dari kanan tetap sama dengan `CF-Connecting-IP`.
3. Bila hasilnya sesuai, setel `TRUSTED_PROXY_HOP_COUNT=2` di berkas `.env` direktori `apps/cms`, lalu buat ulang `cms` (`docker compose -p "$P" $F up -d cms`; `restart` tidak membaca ulang `env_file`). Henti singkat staging saat wadah dibuat ulang.
4. Cek: kesehatan `200`, dan login dari dua jaringan berbeda tidak saling menghabiskan jatah.

**Keadaan sekarang (17 Desember 2026).** Langkah 1 dikerjakan atas pilihan pemilik di dialog pilihan baku. Hasil ukur ulang dengan wadah penguji yang sama:

- **Tanpa `X-Forwarded-For`:** 2 entri. Kiri sama dengan `CF-Connecting-IP`, kanan adalah edge Cloudflare.
- **Dengan satu atau dua entri palsu:** 3 dan 4 entri. Entri palsu hanya menambah di sebelah kiri; entri kedua dari kanan tetap sama dengan `CF-Connecting-IP`.

Staging lalu memakai `TRUSTED_PROXY_HOP_COUNT=2`. Kesehatan `200` setelah `cms` dibuat ulang. Uji login dari dua jaringan berbeda (langkah 4) belum dikerjakan dan butuh orang di dua jaringan.

Dua pelajaran dari proxy bersama:

- Saat menyalakan proxy, Coolify juga menulis ulang berkas rute miliknya sendiri. Router dari berkas lain untuk host yang sama, misalnya yang memasang Basic Auth, bisa kalah karena prioritasnya sama. Router yang harus menang perlu `priority` eksplisit. Sesudah menyalakan ulang proxy, periksa juga rute yang dilindungi, bukan hanya aplikasi sendiri.
- Middleware daftar izin IP di Traefik membaca alamat lawan bicara, bukan `X-Forwarded-For`, sehingga daftar izin "hanya Cloudflare" milik aplikasi lain tetap bekerja.

Mundur: hapus baris `TRUSTED_PROXY_HOP_COUNT`, buat ulang `cms`. Mengembalikan Traefik berarti menghapus argumen `trustedIPs` dari konfigurasi proxy di Coolify dan menyalakan ulang proxy (operasi layanan, pilihan pemilik); itu berlaku untuk semua aplikasi di host.

## 12. Penyimpanan privat untuk pindaian bertanda tangan (S1/20, ADR-SSK-0015)

Isi pindaian memuat nama, NIP, dan tanda tangan (THR-012), jadi tidak disimpan di basis data dan tidak pernah dilayani dari alamat publik. Basis data hanya memegang sidik jari, ukuran, status pemindaian, dan **kunci acak**; isinya ada di penyimpanan privat di belakang `SskFileStore` (`apps/cms/src/modules/ssk/application/file-store.ts`). Ada dua adaptor:

- **Bucket privat lewat S3 API**, untuk produksi. Pemilik memilih Cloudflare R2 (OD-25). Adaptornya diuji terhadap server tiruan; bucketnya **belum dibuat**, dan R2 baru dipakai setelah langkah 4 di bawah lolos.
- **Direktori** di server (`SSK_FILE_STORE_DIR`), untuk mesin lokal, uji, dan staging selama bucketnya belum ada.

**Gagal tertutup.** Tanpa konfigurasi, dengan sebagian dari empat variabel bucket, atau dengan bucket dan direktori sekaligus, aplikasi tidak punya penyimpanan: unggah dan unduh pindaian menjawab `503 STORAGE_UNAVAILABLE` dan tidak ada yang disimpan di mana pun. Tidak ada nilai bawaan dan tidak ada jalur mundur dari satu ke yang lain. `config:validate` menyebut konfigurasi yang keliru.

**Memasang bucket (langkah pemilik dan operator; belum dikerjakan):**

1. **Pemilik membuat satu bucket per stack**, tanpa alamat publik: jangan menyalakan alamat `r2.dev` dan jangan memasang domain. Wilayah, enkripsi di sisi penyedia, masa simpan, dan cara mencadangkannya `(ditetapkan pemilik; belum ditetapkan)`.
2. **Pemilik membuat dua token API R2** yang dibatasi ke bucket itu: "Object Read & Write" untuk `cms`, dan "Object Read only" untuk pemindai dan ekspor.
3. **Isi enam variabel `SSK_FILE_STORE_S3_*`** di berkas `.env` stack; namanya ada di `ops/ssk/staging.env.example`. Jangan menulisnya di berkas `.env` direktori `apps/cms`: semua layanan membaca berkas itu, sehingga pekerjaan latar ikut memegang kunci yang dapat menulis. Kosongkan `SSK_FILE_STORE_DIR` di berkas itu. Tulis nilainya tanpa tanda kutip, karena perintah di langkah 4 membacanya apa adanya. Sejak langkah ini `F` di semua perintah memuat juga `-f ops/ssk/object-store.override.yaml`.
4. **Buktikan bucketnya.** Yang diperiksa adalah hal yang tidak dapat dibuktikan server tiruan: penulisan dengan kunci pekerjaan latar ditolak, dari dua penulisan serentak ke kunci yang sama tepat satu yang diterima (dicoba lima kali), dan kunci yang tidak ada dijawab sebagai tidak ada. Kedua perintah harus menjawab `OK`; bila tidak, bucket itu tidak dipakai:

```bash
docker compose -p "$P" $F run --rm jobs bun run ssk:file-store:check -- --read-only
```

```bash
for name in SSK_FILE_STORE_S3_ACCESS_KEY_ID SSK_FILE_STORE_S3_SECRET_ACCESS_KEY; do
  export "$name=$(grep "^$name=" .env | cut -d= -f2-)"
done
docker compose -p "$P" $F run --rm \
  -e SSK_FILE_STORE_S3_ACCESS_KEY_ID -e SSK_FILE_STORE_S3_SECRET_ACCESS_KEY \
  jobs bun run ssk:file-store:check
unset SSK_FILE_STORE_S3_ACCESS_KEY_ID SSK_FILE_STORE_S3_SECRET_ACCESS_KEY
```

5. **Salin pindaian yang sudah ada**, bila tabel `awcms_ssk_document_files` berisi baris; caranya di **Berpindah dari direktori ke bucket** di bawah. Berkas yang tertinggal tidak dapat diunduh lagi, dan pemindai menahannya sebagai `object_missing`.
6. **Nyalakan:** `docker compose -p "$P" $F up -d cms`, lalu kerjakan **Cek** di bawah.

**Memakai direktori:** pilih satu jalur mutlak di luar direktori yang dilayani web server, misalnya `/var/lib/ssk/files`, milik pengguna layanan `cms`, mode `0700`. Aplikasi menulis berkas dengan mode `0600`. Pasang volume ke jalur itu di `cms` dan `jobs` pada berkas override per lingkungan, bukan pada `compose.production.yaml`, dan isi `SSK_FILE_STORE_DIR` di berkas `.env` direktori `apps/cms`.

**Untuk keduanya:**

- **Cadangan:** isi penyimpanan **harus ikut cadangan** bersama basis data, dari jendela waktu yang sama. Basis data tanpa berkasnya hanya menyisakan sidik jari; berkas tanpa basis data tidak bisa dihubungkan ke dokumennya. Untuk produksi, ini syarat sebelum pindaian nyata diunggah.
- **Berpindah dari direktori ke bucket:** hentikan `cms` dan jadwal pemindai, supaya tidak ada unggahan yang tertinggal. Salin isi `ssk-files/` dengan kunci yang sama. Lalu periksa dari tabelnya, bukan dari direktorinya: setiap `storage_key` yang `scan_status`-nya bukan `rejected` harus ada di bucket dengan SHA-256 yang sama dengan `file_sha256`. Baru setelah itu lanjutkan ke langkah 6 dan nyalakan jadwalnya lagi. Produksi belum dipasang, jadi belum ada pindaian nyata yang perlu dipindahkan.
- **Berkas yatim:** aplikasi menulis objek dulu, baru barisnya. Bila proses mati di antaranya, objeknya tinggal tanpa baris. Menemukannya: ambil daftar kunci berawalan `ssk-files/` dari penyimpanan dan daftar kolom `storage_key` dari tabel `awcms_ssk_document_files`; yang hanya ada di daftar pertama dan lebih tua dari satu jam adalah yatim. Jangan menghapusnya sendiri: tinjau bersama pemilik. Pembersih terjadwal belum ada.
- **Cek:** unggah satu PDF sintetis di staging dengan akun operator surat: jawabannya `201` dan `scanStatus: pending`, dan satu objek baru ada di penyimpanan. Mengunduhnya menjawab `409 FILE_NOT_READY` sampai pemindai (bagian 13) menyatakannya bersih.
- **Mundur:** untuk bucket, keluarkan `ops/ssk/object-store.override.yaml` dari `F`; mengosongkan variabelnya tidak cukup, karena compose menolak nilai kosong selama berkas itu dipakai. Untuk direktori, kosongkan `SSK_FILE_STORE_DIR`. Lalu buat ulang `cms`: unggah kembali menjawab `503`. Berkas dan baris yang sudah ada tidak berubah.

## 13. Pemindaian berkas unggahan (S1/21, ADR-SSK-0008)

Pindaian yang diunggah tidak boleh dilayani sebelum diperiksa (THR-011), dan dokumen baru menjadi `signed` setelah pemindaian bersih, bukan saat unggah ([ADR-SSK-0008](adr/0008-pemindaian-pindaian.md)). Pindaian ST yang bersih sekaligus mengubah status surat tugasnya menjadi Ditandatangani; pindaian SPD tidak (REQ-027). Pemeriksaannya dikerjakan satu pekerjaan latar, `bun run ssk:files:scan`, yang berjalan sebagai peran basis data `awcms_worker` (tanpa pengguna). Pemindainya adalah daemon ClamAV (`clamd`) di server sendiri (OD-26). Adaptornya sudah ada di kode; daemonnya **belum dipasang di server mana pun**.

**Urutan pemeriksaan satu berkas.** Tidak ada langkah yang dapat meloloskan berkas sebelum langkah terakhir:

1. Sidik jari (SHA-256) isi di penyimpanan dibandingkan dengan yang tercatat. Isi yang berubah **ditolak**. Objek yang tidak ada atau tidak dapat dibaca **menahan** berkasnya: penyimpanannya bisa salah atau belum lengkap, sedangkan penolakan tidak dapat ditarik kembali.
2. Pemeriksaan struktur: tipe dinilai ulang dari isi, lalu PDF yang memuat skrip (`/JavaScript`, `/JS`), aksi peluncuran (`/Launch`), berkas tertanam, media kaya, pengiriman formulir, atau enkripsi **ditolak** (`rejected`) dengan kode alasan ([runbook-operasi.md](runbook-operasi.md) bagian 8). Pemeriksaan ini tidak mengenali perangkat lunak berbahaya dan tidak dapat melihat ke dalam aliran terkompresi; ia hanya menyaring serangan paling murah.
3. `clamd`. Hanya jawaban "bersih" dari daemon yang tanda tangannya cukup baru yang membuka berkas. Temuan menolaknya. Jawaban lain, waktu habis, atau sambungan yang putus **menahannya**: berkas tetap `pending`, tidak pernah dilayani, dokumennya tetap `issued`, dan ditanyakan lagi pada jalan berikutnya.

Satu jalan menanyakan semua berkas yang menunggu, yang terbaru lebih dulu, sehingga berkas yang tidak pernah dapat dinilai tidak menghalangi yang lain. Jalan itu berhenti lebih awal hanya bila penyimpanan atau daemonnya sendiri tidak terjangkau, dan baris statusnya menyebut hal itu. Selama ada berkas yang ditahan, pekerjaan berakhir `partial` (kode keluar 1) dan mencetak jumlah serta kode alasannya; arti tiap kode ada di [runbook-operasi.md](runbook-operasi.md) bagian 8. Tanpa penyimpanan yang sah (bagian 12) pekerjaan gagal (`failed`) dan tidak menyentuh apa pun.

**Memasang `clamd` (operator server, setelah keputusan pemilik; belum dikerjakan).** `ops/ssk/clamav.override.yaml` menambah dua layanan dari satu image yang dipatok dengan digest. Keduanya berjalan tanpa root:

- `clamav`, daemon yang menilai berkas. Ia mengurai berkas asing, jadi jaringannya tidak punya jalan keluar dan ia tidak dapat mengubah tanda tangannya sendiri. Soketnya tidak meminta kata sandi: hanya `jobs` yang satu jaringan dengannya. Jangan menambahkan `ports:` atau layanan lain ke jaringan `scan`.
- `clamav-signatures`, `freshclam` yang mengunduh tanda tangan baru. Ia punya jalan keluar dan tidak pernah menerima berkas.

Langkahnya:

1. **Ukur memori bebas** server dengan `free -h`. Kedua kontainer bersama dibatasi 4 GiB (keputusan pemilik 2026-12-22): 3 GiB untuk daemon dan 1 GiB untuk `freshclam`. Bila server tidak menyisakan sebanyak itu, berhenti dan laporkan ke pemilik.
2. **Isi `SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS`** di berkas `.env` stack: umur terbesar, dalam hari, tanda tangan yang masih boleh menyatakan berkas bersih. Nilainya 7 (keputusan pemilik 22 Desember 2026, OD-26), dan kedua berkas contoh `.env` sudah memuatnya. Jangan di bawah 2: tanda tangan baru terbit sekali atau dua kali sehari, jadi batas 1 hari ikut menahan berkas saat semuanya berjalan baik. Selama kosong, compose menolak berjalan dengan override ini.
3. **Pastikan `jobs` membaca penyimpanan yang sama dengan `cms`** (bagian 12). Penyimpanan yang salah menahan setiap berkas sebagai `object_missing`. `ops/ssk/object-store.override.yaml` memberi keduanya bucket yang sama. Untuk direktori, pasang volume yang sama dan pastikan hitungan ini sama dengan jumlah berkas di `cms`:

```bash
docker compose -p "$P" $F run --rm jobs sh -c 'find "$SSK_FILE_STORE_DIR/ssk-files" -type f | wc -l'
```

4. **Nyalakan kedua layanan.** Sejak langkah ini `F` di semua perintah memuat juga berkas pemindainya. Kedua berkas konfigurasinya harus terbaca oleh semua pengguna (`-rw-r--r--`), karena kontainernya tidak berjalan sebagai root; clone yang dibuat dengan `umask 077` tidak memenuhinya. `clamav` harus menjadi `healthy`, dan lognya harus menyebut lebih dari 3 juta tanda tangan. Jumlah yang jauh lebih kecil berarti basis `main` tidak termuat, dan daemon seperti itu tetap menyatakan berkas bersih. Unduhan dari internet belum pernah dicoba dengan konfigurasi ini, jadi baca log `clamav-signatures` sampai ia menyatakan basis datanya mutakhir:

```bash
F="$F -f ops/ssk/clamav.override.yaml"
ls -l ops/ssk/clamd.conf ops/ssk/freshclam.conf
docker compose -p "$P" $F up -d clamav clamav-signatures
docker compose -p "$P" $F ps clamav clamav-signatures
docker compose -p "$P" $F logs clamav | grep signatures
docker compose -p "$P" $F logs clamav-signatures
```

5. **Jalankan pekerjaannya sekali.** Latihan kering tidak memindai apa pun; ia harus menyebut `scanner: clamd`:

```bash
docker compose -p "$P" $F run --rm jobs bun run ssk:files:scan -- --dry-run
docker compose -p "$P" $F run --rm jobs bun run ssk:files:scan
```

6. **Uji di staging dengan data sintetis**, dengan akun operator surat. Jalankan pekerjaannya setelah tiap unggahan:
   - PDF sintetis biasa untuk dokumen ST: berkas menjadi `clean`, dokumen menjadi `signed`, unduhannya berhasil, dan surat tugasnya tampil berstatus Ditandatangani dengan waktunya di linimasa. Layar surat yang dibiarkan terbuka menyebut hasilnya beserta nomor suratnya.
   - PDF sintetis yang memuat `/JavaScript`: berkas menjadi `rejected` dengan alasan `script`, dan layar suratnya menyebut alasannya.
   - PDF sintetis yang terkunci kata sandi sebagai pengganti pada surat yang sudah bertanda tangan: penggantinya menjadi `rejected` dengan alasan `encrypted`, dan pindaian yang lama tetap berlaku dan dapat diunduh.
   - Daemon dihentikan (`docker compose -p "$P" $F stop clamav`), lalu satu PDF sintetis lagi: pekerjaan berakhir `partial` dengan alasan `scanner_not_reachable` dan berkasnya tetap `pending`. Nyalakan daemonnya lagi dan jalankan pekerjaannya sekali lagi: berkas itu menjadi `clean`.
   - PDF yang memuat berkas uji EICAR: berkas menjadi `rejected` dengan nama tanda tangan yang mengenalinya sebagai alasan, misalnya `win_test_eicar_hdb_1`, dan layar suratnya menyebut ancaman. Ini membuktikan bahwa daemonnya mengenali ancaman. `eicar.com` adalah berkas uji 68 bita yang tidak berbahaya dari [eicar.org](https://www.eicar.org/download-anti-malware-testfile/); PDF-nya dibuat di mesin sendiri:

```bash
{ printf '%%PDF-1.7\n1 0 obj\n<< /Length 68 >>\nstream\n'; cat eicar.com
  printf '\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%%%EOF\n'; } > eicar.pdf
```

7. **Jadwalkan** setelah langkah 6 lolos, misalnya tiap 5 menit. Selama satu jalan belum selesai, jalan berikutnya dilewati, jadi jadwal rapat aman. `ops/run-job-compose.sh` hanya membaca satu berkas compose (bagian 9) dan tidak akan menemukan daemonnya; panggil compose langsung, dengan semua berkas yang ada di `F`:

```cron
*/5 * * * * cd <direktori-stack> && docker compose -p <nama-project> -f compose.production.yaml -f ops/ssk/traefik.override.yaml -f ops/ssk/object-store.override.yaml -f ops/ssk/clamav.override.yaml run --rm jobs bun run ssk:files:scan
```

8. **Pantau.** `ssk:metrics:check` memberi peringatan `scan_pending` bila sebuah berkas menunggu lebih dari 15 menit (bagian 15). Berkas surat yang sudah dicabut tidak dihitung: pemindai tidak memeriksanya lagi. `freshclam` memeriksa tanda tangan baru 12 kali sehari, dan daemon memuatnya sendiri dalam sepuluh menit. Bila unduhannya berhenti, berkas mulai ditahan dengan alasan `signatures_outdated`.

**Memperbarui ClamAV.** `bun run deps:freshness` ikut membandingkan versi yang dipatok. Seri 1.5 bukan seri dukungan panjang: menurut [kebijakan ClamAV](https://docs.clamav.net/faq/faq-eol.html), versi yang masa dukungnya berakhir dapat diblokir dari unduhan tanda tangan. Akibatnya bagi SSK adalah berkas ditahan, bukan berkas lolos. Ganti tag dan digest di override lewat pull request, lalu ulangi langkah 4 sampai 6 di staging.

**Mundur:** hentikan `clamav` dan `clamav-signatures`, lalu keluarkan `ops/ssk/clamav.override.yaml` dari `F`. Berkas yang belum dinilai ditahan lagi; yang sudah dinilai tidak berubah. Migrasi `9025` tidak punya langkah mundur terpisah.

## 14. Ekspor keluar (S1/24)

Rencana keluar (EXIT-001, [blueprint.md](blueprint.md) bagian 8) mensyaratkan data dapat dibawa keluar dalam bentuk yang terbuka dan teruji. Perintahnya `bun run ssk:export` menulis satu folder baru per tenant. Ia berjalan dengan peran basis datanya sendiri, `awcms_ssk_export` (`sql/9027`, [ADR-SSK-0016](adr/0016-ekspor-keluar-memuat-biaya-dan-nip.md)). Peran itu tidak bisa masuk sampai operator membukanya untuk satu ekspor. Perintah itu manual: tidak ada jadwal dan tidak ada entri cron.

**Isi folder:** `tables/<tabel>.csv` (22 tabel, UTF-8, CRLF; sel yang diawali `=`, `+`, `-`, `@` dinetralkan dan dipulihkan oleh pembaca CSV di `domain/exit-export.ts`), `snapshots/<jenis>/<id>.json` (cuplikan beku surat, putaran, biaya dan identitas tiap putaran, agenda, dan templat), `files/<id dokumen>/<id berkas>.pdf` (hanya pindaian bertanda tangan yang sudah `clean`, persis sama bajtnya), `logos/<id logo>.png` atau `.jpg` (setiap logo kop surat, juga yang sudah diganti, karena surat lama merujuknya), `manifest.json` (baris, ukuran, SHA-256, dan apa yang tidak dibawa) dan `SHA256SUMS`. Formatnya versi 4 sejak logo kop surat ikut (REQ-080). Folder versi 1 (dari sebelum ADR-SSK-0016), 2, dan 3 tetap dapat diperiksa dengan `ssk:export:verify`.

**Seluruh folder rahasia.** Ia memuat rincian biaya, nama, NIP lengkap, dan tanda tangan (OD-27; pengecualian tertulis di REQ-034 dan REQ-035). Siapa pun yang memegangnya melihat semuanya, di luar pembatasan aplikasi. Yang tidak keluar hanya posisi staf: peran ekspor tidak punya hak baca atas tabel itu, dan manifest menyebutnya.

**Keputusan pemilik (2026-12-22):** ekspor dijalankan admin sistem yang ditunjuk. Salinannya disimpan di volume terenkripsi offline milik instansi, dibuka hanya oleh penanggung jawab ekspor, dan tidak ditinggal di server. Salinan dimusnahkan setelah 30 hari, kecuali jadwal retensi arsip instansi lebih panjang (belum diperiksa). Nama orangnya dicatat instansi di luar repositori ini.

**Langkah operator (bukan oleh agent; belum dikerjakan):**

1. **Siapkan.** Pasang volume terenkripsi itu di server dan buat satu folder di dalamnya milik uid 1000 (pengguna di dalam wadah), mode `0700`. Folder tujuan ekspor sendiri harus belum ada. Siapkan juga ID pengguna operator pada tenant itu: pengguna aktif, bukan akun delegasi.
2. **Buka peran ekspor**, dari `psql` dengan akun `POSTGRES_USER`. `\password` menanyakan kata sandi tanpa menampilkannya, dan yang sampai ke server hanya bentuk SCRAM-nya. Pakai kata sandi acak dari huruf dan angka saja, karena ia ditulis di dalam URL pada langkah 3. Batas waktunya cukup beberapa jam:

```
docker compose -p "$P" $F exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

```sql
\password awcms_ssk_export
ALTER ROLE awcms_ssk_export LOGIN VALID UNTIL '<tanggal dan jam, dengan zona waktu>';
```

3. **Jalankan ekspor.** DSN-nya memakai peran `awcms_ssk_export` dan host `<nama-project>-postgres` (bagian 3), dan dibaca dari berkas berizin 600. **Jangan menulisnya ke `.env` mana pun:** semua layanan membaca berkas itu, dan `config:validate` menolaknya. Baris `-v` kedua hanya untuk penyimpanan berupa direktori, dipasang hanya-baca pada jalur `SSK_FILE_STORE_DIR`; dengan bucket, hapus baris itu, karena `F` sudah memberi layanan ini kunci yang hanya dapat membaca (bagian 12):

```bash
SSK_EXPORT_DATABASE_URL="$(cat <berkas berizin 600>)" \
docker compose -p "$P" $F --profile jobs-dedicated run --rm \
  -e SSK_EXPORT_DATABASE_URL \
  -v <folder di volume terenkripsi>:/export \
  -v <penyimpanan pindaian>:<nilai SSK_FILE_STORE_DIR>:ro \
  jobs-dedicated bun run ssk:export -- \
  --tenant-id=<id tenant> --operator-id=<id pengguna operator> --out=/export/ssk-<tanggal>
```

Layanannya harus `jobs-dedicated`: hanya layanan itu yang tidak membawa login bersama, dan ekspor menolak mulai bila menemukannya. `ops/run-job-compose.sh` tidak dapat dipakai karena tidak meneruskan variabel tambahan.

**Kebutuhan.** Lima tahun data sintetis (20.000 ST) menjadi 91.603 berkas kecil, 209 MB, di luar pindaian bertanda tangan, yang ikut disalin sebesar aslinya. Ekspor dan pemeriksaannya selesai dengan memori 512 MiB, dan juga dengan 384 MiB; dengan 256 MiB ekspornya mati dan meninggalkan foldernya ([hasil-uji-beban.md](hasil-uji-beban.md)). Keduanya bekerja berkas demi berkas, jadi di disk yang lambat atau server yang sibuk ia bisa berjalan belasan menit. Jangan menjalankan migrasi selama itu ([runbook-operasi.md](runbook-operasi.md) bagian 4).

**Menghentikan ekspor.** Ctrl-C atau `Ctrl-\` menghentikannya dengan rapi: foldernya dihapus dan kegagalannya tercatat di audit. Perintahnya langsung menyebut nama folder itu. Tunggu sampai ia berakhir sendiri; baris terakhirnya menyebut apa yang terjadi dengan foldernya. Menghapus folder besar bisa butuh belasan detik, dan Ctrl-C berikutnya tidak mempercepat atau merusaknya. Bila Ctrl-C datang saat ekspornya sudah selesai, foldernya tetap ada dan baris terakhir mengatakannya. Dari terminal lain, pakai `docker stop -t 300 <wadah>`: tanpa `-t`, Docker mematikannya paksa sesudah 10 detik. Bila sambungan ke server terputus, ekspornya bisa berhenti dengan cara yang sama atau berjalan terus sampai selesai. Masuk lagi, tunggu sampai wadahnya hilang dari `docker ps`, lalu lihat isi volumenya.

Bila perintahnya tidak berakhir dan isi foldernya tidak berkurang lagi, basis data atau penyimpanan pindaiannya tidak menjawab. Matikan paksa dengan `docker kill <wadah>`, lalu hapus foldernya sendiri.

Folder `<tujuan>.partial` hanya bisa tertinggal bila prosesnya dimatikan paksa (`docker kill`, memori habis, server mati) atau volumenya tidak bisa ditulis lagi. Untuk yang kedua, baris terakhir perintah itu menyebut foldernya, dan catatan gagal di audit berstatus `folder_left`. Isinya sama rahasianya, jadi hapus sebelum volume dilepas.

4. **Tutup peran segera setelah selesai, juga bila ekspor gagal**, di `psql` yang sama. `NOLOGIN` hanya menolak login baru; sesi yang sudah terbuka tetap bisa membaca sampai diakhiri, jadi hitungan di baris terakhir harus 0:

```sql
ALTER ROLE awcms_ssk_export NOLOGIN PASSWORD NULL;
SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE usename = 'awcms_ssk_export';
SELECT count(*) FROM pg_stat_activity WHERE usename = 'awcms_ssk_export';
```

Lalu hapus berkas DSN-nya. `bun run security:readiness` memberi peringatan selama peran itu masih bisa masuk atau masih punya sesi terbuka.

5. Catat **SHA-256 manifest** yang dicetak perintah itu di tempat lain daripada folder. Hanya itu yang membuktikan kemudian bahwa `manifest.json` dan `SHA256SUMS` tidak ditulis ulang bersama.
6. Periksa salinan tanpa sambungan ke basis data: `bun run ssk:export:verify -- --dir=<folder>`. Kode keluar 0 berarti semua berkas cocok dengan daftar dan manifest.
7. Kode keluar 0 hanya untuk ekspor yang lengkap. Kode keluar 1 berarti `partial`, gagal, ditolak, dihentikan, atau dilewati: baca baris-baris terakhirnya. `skipped` berarti ekspor lain masih berjalan dan perintah ini tidak menulis apa pun; tunggu yang itu berakhir, lalu ulangi. Folder dengan nama akhirnya hanya ada pada `complete` dan `partial`, dan bila ekspornya dihentikan sesudah selesai. Status `partial` punya dua arti. Bila ada pindaian yang masih menunggu pemindai, hilang, atau berubah isinya, manifest menyebut berkasnya satu per satu: selesaikan penyebabnya, lalu ulangi ke folder baru. Pindaian yang menunggu pada surat yang sudah dicabut juga disebut di manifest, tetapi tidak membuat ekspor `partial`, karena pemindai tidak memeriksanya lagi. Bila isi sebuah surat atau putaran berbeda dari sidik jari yang tercatat, `ssk:export:verify` menyebut berkasnya: itu temuan tentang data di basis data, bukan tentang salinannya, dan mengulang ekspor tidak mengubahnya. Laporkan ke pemilik dan jangan menyunting barisnya.
8. Lepas volume dari server, lalu musnahkan salinannya menurut keputusan pemilik di atas.
9. **Uji ke lingkungan kosong yang sebenarnya** sebelum Gerbang 15: pasang stack kosong, baca CSV ke tabel, dan cocokkan hitungan baris dan SHA-256 PDF dengan manifest. Uji integrasi sudah melakukannya ke skema kosong (`ssk-export.integration.test.ts`), tetapi bukan pengganti uji operator di mesin lain dan tidak membuktikan sistem lain dapat memuatnya (di luar lingkup S1/24).

Setiap ekspor mencatat `ssk.export.started` dan `ssk.export.finished` (atau `ssk.export.failed`) di jejak audit, dengan ID pengguna operator, kode, dan hitungan saja. ID operator yang kosong, tidak dikenal, tidak aktif, atau milik tenant lain menghentikan ekspor sebelum ada yang dibaca. ID itu **pernyataan yang dicocokkan dengan tenant, bukan bukti siapa yang mengetik perintahnya**. `ssk.export.finished` ditulis tepat sebelum folder mendapat nama akhirnya: bila `ssk.export.failed` menyusul untuk ID ekspor yang sama, salinan itu tidak jadi. `ssk.export.started` tanpa salah satu dari keduanya berarti ekspornya masih berjalan, dimatikan paksa, atau gagal saat basis datanya tidak menjawab. Yang terakhir itu disebut juga oleh baris terakhir perintahnya.

**Sisa risiko:** pemegang DSN peran ekspor dapat membaca tenant mana pun, dan dapat menulis baris `ssk.export.*` atas nama pengguna aktif mana pun di tenant itu. Karena itu peran dibuka hanya selama ekspor berjalan. **Mundur:** hapus foldernya; ekspor tidak mengubah apa pun di basis data selain jejak audit.

## 15. Metrik dan peringatan (S1/25)

Sinyal operasi S1 ada sejak S1/25 ([system-design.md](system-design.md) bagian 9). Tidak ada layanan pemantauan baru dan **tidak ada saluran peringatan atau penerima yang disetel di repositori ini**; memilih saluran dan penerimanya adalah keputusan pemilik: (ditetapkan pemilik; belum ditetapkan). Semuanya di bawah adalah langkah operator dan belum dikerjakan.

**Yang sudah ada di kode:**

- `bun run ssk:metrics:check`: pekerjaan hanya-baca, berjalan sebagai `awcms_worker`, tanpa migrasi baru. Untuk tiap tenant aktif ia membaca umur langkah `open` terlama (dan berapa yang lewat batas tunggu alurnya, bawaan 2 hari kerja, OD-07), umur pindaian `pending` terlama (tanpa surat yang sudah dicabut), umur pengiriman peristiwa domain `pending` terlama, penolakan `MEMBER_CONFLICT` seminggu terakhir, penolakan baca terbanyak oleh satu pengguna dalam 10 menit, dan selisih buku nomor dengan dokumen. Hasilnya angka saja, tanpa nama, NIP, atau ID pengguna.
- Bila ada sinyal yang melewati batas: satu baris log `warning` per sinyal (`signal`, `value`, `limit`, `unit`), status pekerjaan `partial`, dan kode keluar 1. Pekerjaan yang sehat berakhir `success` dan kode keluar 0. Pekerjaan sudah tercantum di `apps/cms/ops/awcms-jobs.crontab` setiap 5 menit.
- `ops/ssk-backup-age-check.sh`: umur cadangan berhasil terakhir, gagal bila lebih dari 26 jam (`SSK_BACKUP_MAX_AGE_HOURS`), dari waktu ubah penanda `.last-object-count` yang hanya diperbarui skrip cadangan setelah lolos pemeriksaannya.
- Kesiapan basis data: `/api/v1/health` tetap liveness (restart tidak memperbaiki database). `ops/synthetic-check.sh` yang sudah ada membaca `/api/v1/database/pool/health` (`databaseReachable`, `circuitBreakerState`) dan mengabarkan kegagalan pertama dan pemulihannya sekali.

**Langkah operator:**

1. **Pilih saluran dan penerima peringatan** (pemilik). Hanya pemilik yang memutuskannya; jangan menaruh token atau alamat di repositori.
2. **Jadwalkan pekerjaan.** Salin entri `ssk:metrics:check` dari `ops/awcms-jobs.crontab` ke jadwal server, dengan `ops/run-job.sh` dan file env hasil bangkitan yang sama dengan pekerjaan lain (tidak memerlukan `DATABASE_URL`).
3. **Pasang pemeriksa host.** Jadwalkan `ops/ssk-backup-age-check.sh` (misalnya tiap jam) di host yang sama dengan skrip cadangan, dengan `AWCMS_BACKUP_DEST` yang sama, dan `ops/synthetic-check.sh` (tiap 10 menit, `AWCMS_BASE_URL` ke alamat lingkungan). Keduanya hanya mengirim pesan bila operator menyediakan pustaka lewat `AWCMS_NOTIFY_LIB` yang mendefinisikan `notify_telegram`; tanpa itu hasilnya hanya log dan kode keluar.
4. **Sambungkan kode keluar atau log ke saluran pilihan pemilik.** Pilihan yang tidak menambah layanan: pembungkus cron yang mengabarkan kode keluar bukan nol, atau pengirim log yang ada (`ops/ship-logs.sh`) dengan penyaring atas `"signal"`. Memakai gauge `job_run_item_count` atau `job_run_total{status="partial"}` memerlukan adaptor metrik yang didaftarkan penerapan (hulu tidak mendaftarkan satu pun secara bawaan; `apps/cms/docs/awcms/observability-metrics.md`), dan itu keputusan penerapan terpisah.
5. **Baca p95 waktu jawab baca (NFR-01, 500 ms)** hanya bila ada penggores metrik: p95 `http_request_duration_ms` per pola rute, misalnya
   `histogram_quantile(0.95, sum by (le, routePattern) (rate(http_request_duration_ms_bucket[5m])))`. Tanpa penggores, angkanya hanya dapat diukur dengan `bun run ssk:load` (hasil-uji-beban.md), bukan dipantau.
6. **Uji alurnya di staging dengan data sintetis**, bukan di produksi: jalankan `ssk:metrics:check` (harus `success`), lalu buat satu keadaan yang melewati batas (misalnya pengajuan sintetis yang dibiarkan lebih dari 2 hari kerja) dan pastikan peringatannya sampai ke saluran yang dipilih.

**Yang belum ada:** metrik antrean SRIKANDI dan tanda tangan `unknown` (E2), batas tunggu bila pemilik mengubah OD-07, dan saluran peringatan. **Mundur:** hapus entri jadwalnya; pekerjaan tidak mengubah apa pun.

## Catatan produksi

- Produksi **tidak dinyalakan** sebelum cadangan luar-host teruji (langkah 9 dengan `OFFSITE_SSH_TARGET` yang ditetapkan pemilik). Syarat Gerbang 15 dikecualikan pemilik ([ADR-SSK-0014](adr/0014-pengecualian-gerbang-oleh-pemilik.md)).
- Rahasia produksi berbeda dari staging. Data nyata tidak pernah masuk staging.
- Langkah 1 untuk `ssk.dinkes.top` baru dikerjakan saat produksi akan dinyalakan.
- `TRUSTED_PROXY_HOP_COUNT` produksi mengikuti bagian 11. Proxy bersama sudah memercayai Cloudflare, jadi nilai yang diharapkan juga `2`, tetapi tetap diukur ulang di stack produksi sebelum dinyalakan; jangan menyalin nilai staging tanpa ukur.
- **Kompilasi JIT PostgreSQL.** Layar SSK mematikannya sendiri, per transaksi ([system-design.md](system-design.md) bagian 5), jadi tidak ada yang harus diatur untuk layar itu. Layar platform dan pekerjaan terjadwal, termasuk pekerjaan SSK, tetap memakai setelan server. Bila salah satunya memerlukan beberapa detik pada data besar, mematikan `jit` di PostgreSQL adalah pilihan pemilik.

## Langkah template yang tidak berlaku untuk SSK

- Build dan penyajian `storefront`, serta `db:seed:cms`: dilewati.
- Menarik image dari GHCR: bukan jalur SSK sekarang; image dibangun di server dari commit yang dicatat.
- `compose.yaml` (basis data lokal): hanya untuk pengembangan.

## Yang belum pasti, harus dicek di server sebelum dijalankan

- Terbukti pada staging 17 Desember 2026: Docker Compose v5.8.1 menerima override ini (`config -q` lolos), entrypoint `http`/`https` dan resolver `letsencrypt` sesuai, `https://ssk-staging.dinkes.top/api/v1/health` menjawab 200, dan HTTP dialihkan ke HTTPS.
- `TRUSTED_PROXY_HOP_COUNT`: selesai untuk staging 17 Desember 2026 (bagian 11): Traefik memercayai Cloudflare, ukur ulang sesuai, nilai `2`. Untuk produksi tinggal diukur ulang di stack produksi. `config:validate` menolak variabel itu bila `TRUSTED_PROXY_ENABLED` tidak `true`.
- Kapasitas (memori, disk) untuk PostgreSQL 18 tambahan.
- `docker compose ... run --rm jobs bun run config:validate` (skrip ada di `apps/cms/package.json`) belum dicoba; gunakan sebagai pemeriksaan tambahan, bukan syarat.
- Jadwal cadangan dan zona waktu server (jadwal pekerja platform mengikuti zona server).

## Changelog

### 2026-12-25 - v0.12.10

- Bagian 14: jumlah berkas, ukuran, dan memori yang dibutuhkan ekspor pada lima tahun data sintetis; jangan menjalankan migrasi selama ekspor berjalan (REQ-036, #314).

### 2026-12-25 - v0.12.9

- Bagian 14: cara menghentikan ekspor, termasuk `docker stop`, sambungan yang terputus, dan perintah yang tidak berakhir; dua keadaan yang masih bisa meninggalkan folder `.partial`; dan arti catatan mulai tanpa catatan akhir. Ekspor yang dilewati karena ekspor lain masih berjalan kini berakhir dengan kode 1, bukan 0 (REQ-036, #312).

### 2026-12-25 - v0.12.8

- Catatan produksi: layar SSK mematikan kompilasi JIT sendiri; setelan server hanya menyangkut layar platform (NFR-01, #307).

### 2026-12-24 - v0.12.7

- Bagian 13: langkah 6 memeriksa juga yang disebut layar surat dan pindaian pengganti yang ditolak, dan menyebut alasan yang benar untuk berkas uji EICAR: nama tanda tangannya, bukan `infected`. Bagian 13 sampai 15: pindaian yang menunggu pada surat yang sudah dicabut tidak memicu `scan_pending` dan tidak membuat ekspor `partial` (REQ-027, #290).

### 2026-12-24 - v0.12.6

- Bagian 13: pindaian ST yang bersih mengubah dokumen dan surat tugasnya menjadi `signed`; langkah 6 memeriksa keduanya (REQ-027, #288).

### 2026-12-23 - v0.12.5

- Bagian 14: ekspor keluar memuat 22 tabel dan gambar logo kop di folder `logos/`, dan formatnya versi 4 (REQ-080, #251). Folder versi 1 sampai 3 tetap dapat diperiksa.

### 2026-12-23 - v0.12.4

- Bagian 14: ekspor keluar memuat 21 tabel dan formatnya versi 3, karena daftar bersama sumber dana dan kode rekening ikut (REQ-079, #260). Folder versi 1 dan 2 tetap dapat diperiksa.

### 2026-12-22 - v0.12.3

- Langkah 3: tanpa dua variabel MFA, setiap izin yang hanya dipegang pejabat atau admin lembaga ditolak bagi akun tanpa faktor terdaftar (REQ-077), bukan hanya lima tindakan berverifikasi ulang.

### 2026-12-22 - v0.12.2

- Bagian 13 langkah 2: `SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS` bernilai 7, keputusan pemilik 22 Desember 2026 (OD-26). Kedua berkas contoh `.env` memuatnya.

### 2026-12-22 - v0.12.1

- Langkah 3: `AUTH_MFA_ENABLED=true` dan `AUTH_MFA_SECRET_ENCRYPTION_KEY` masuk daftar variabel aplikasi. Sebelumnya panduan ini tidak menyebut keduanya, sedangkan contoh bawaannya `false`: tanpa keduanya lima tindakan berverifikasi ulang tidak dapat dilakukan. Kuncinya tunggal dan harus disimpan di luar cadangan basis data.

### 2026-12-22 - v0.12.0

- Bagian 12 ditulis ulang: adaptor bucket (ADR-SSK-0015) di samping direktori, langkah pemilik dan operator dengan dua pasang kunci, `ssk:file-store:check` untuk membuktikan bucketnya, berpindah dari direktori, dan cara menemukan berkas yatim. Bagian 13 dan 14 mengikuti.

### 2026-12-22 - v0.11.0

- Bagian 13 ditulis ulang: adaptor `clamd` ada (ADR-SSK-0008), dipasang lewat `ops/ssk/clamav.override.yaml` sebagai dua layanan, daemon tanpa jalan keluar dan pengunduh tanda tangan; langkah operator dari ukuran memori sampai jadwal, uji dengan berkas EICAR, dan cara memperbarui versinya. Objek yang hilang menahan berkas, tidak lagi menolaknya. Batas umur tanda tangan menunggu pemilik.

### 2026-12-22 - v0.10.0

- Bagian 14: ekspor keluar memakai peran basis data `awcms_ssk_export` (`sql/9027`, ADR-SSK-0016) dan memuat biaya serta NIP lengkap. Langkah operator ditulis ulang: buka dan tutup peran untuk satu ekspor, layanan `jobs-dedicated`, `--operator-id`, penyimpanan hanya-baca, arti `partial`, tempat dan lama simpan salinan.

### 2026-12-18 - v0.9.0

- Bagian 8: bootstrap unit pertama dan rujukan ke [runbook-operasi.md](runbook-operasi.md) (S1/26); kalimat usang bahwa fitur SSK belum ada kodenya dihapus.

### 2026-12-18 - v0.8.0

- Bagian 15: metrik dan peringatan (S1/25): `ssk:metrics:check`, `ssk-backup-age-check.sh`, kesiapan basis data lewat pemeriksaan sintetik yang ada, dan langkah operator; saluran dan penerima peringatan belum ditetapkan pemilik.

### 2026-12-18 - v0.7.0

- Bagian 14: ekspor keluar (S1/24): `ssk:export` dan `ssk:export:verify`, isi folder, apa yang tidak keluar (biaya, NIP lengkap; OD-27), dan langkah operator termasuk uji ke lingkungan kosong yang sebenarnya.

### 2026-12-18 - v0.6.0

- Bagian 13: pemindaian berkas unggahan (S1/21): pemeriksaan struktur, pemindai gagal tertutup dengan karantina, pekerjaan manual `ssk:files:scan`, dan langkah pemilik untuk memilih dan memasang produk pemindai (OD-26).

### 2026-12-18 - v0.5.0

- Bagian 12: penyimpanan privat pindaian bertanda tangan (S1/20): gagal tertutup, direktori di luar web, izin 0700 dan 0600, ikut cadangan, berkas yatim, langkah pemilik.

### 2026-12-17 - v0.4.0

- Produksi dibuka untuk semua pengguna setelah S1 dan latihan pemulihan cadangan luar-host, tanpa menunggu Gerbang 15 (ADR-SSK-0014).

### 2026-12-17 - v0.3.0

- Bagian 11: Traefik bersama memercayai rentang IP Cloudflare (pilihan pemilik). Ukur ulang sesuai harapan: entri kedua dari kanan selalu IP klien, entri palsu tetap di kiri. Staging memakai `TRUSTED_PROXY_HOP_COUNT=2`. Pelajaran: rute Coolify ditulis ulang saat proxy menyala, sehingga router lain untuk host yang sama butuh `priority`.

### 2026-12-17 - v0.2.0

- Bagian 11: IP klien diukur di staging. Hanya IP edge Cloudflare yang sampai ke aplikasi, header palsu dibuang. Pemilik memutuskan Traefik memercayai Cloudflare, lalu `TRUSTED_PROXY_HOP_COUNT=2` setelah diukur ulang. Sampai itu selesai, nilainya tetap bawaan 1.

### 2026-12-17 - v0.1.1

- Pelajaran pemasangan staging pertama: host DSN `<nama-project>-postgres`, izin `docker/postgres-init`, stdin pada `compose run`, dan urutan inisialisasi tenant sebelum rute publik. Keadaan sekarang: staging berjalan.

### 2026-12-17 - v0.1.0

- Versi awal.
