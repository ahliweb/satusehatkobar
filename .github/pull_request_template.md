<!-- Repo ini publik: jangan menulis rahasia, data pribadi, atau nama repo privat. -->

Closes #<nomor issue>

## Ringkasan
Satu sampai tiga kalimat: apa yang berubah dan mengapa.

## Jenis perubahan
- [ ] Dokumen
- [ ] Software
- [ ] Keduanya

## Bukti verifikasi
Perintah dan hasilnya (tempel keluaran asli, bukan ringkasan). Check wajib repo harus berstatus `SUCCESS`.

```text
$ <perintah>
<hasil>
```

## Risiko dan rollback
Dampak bila gagal, cara mendeteksi, dan cara mundur (misalnya `git revert`). Bila tidak menyentuh produksi, tulis `Tidak menyentuh produksi` beserta alasannya.

## Dampak keamanan, privasi, dan aksesibilitas
Hasil penilaian untuk tiga hal itu, atau `tidak relevan: alasan`.

## Dokumen yang diperbarui
- [ ] Dokumentasi yang terdampak diperbarui di PR ini (README, changelog, versi, catatan rilis), atau `tidak ada: alasan`
- [ ] `git diff --name-only` sesuai scope issue; selisihnya dilaporkan sebagai temuan

## Pemeriksaan
- [ ] PR ini memuat tepat satu tujuan dan menutup issue lewat `Closes #n`
- [ ] Tidak ada rahasia, token, kunci API, isi `.env`, atau data pribadi di berkas, commit, maupun deskripsi PR
- [ ] Tidak ada nama, path, atau tautan repo privat
- [ ] Tidak ada kode fitur SSK sebelum Gerbang 9 lolos (`docs/ssk/gerbang-9.md`)
- [ ] `bun run ssk:spec:check` bersih
- [ ] Changeset ditambahkan bila perilaku publik, struktur, dependensi, atau deployment berubah
- [ ] Sinkronisasi hulu digabung dengan **merge commit**

## Dikerjakan oleh
- [ ] Manusia
- [ ] Agent AI (sebut agent dan model): ...
