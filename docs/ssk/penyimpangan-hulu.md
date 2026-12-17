# Penyimpangan lokal dari hulu oleh modul ssk

## Metadata

- Version: `v0.1.0`
- Last updated: `2026-12-18`
- Changeset: `Daftar awal dari S1/01.`

Modul `ssk` aditif, tetapi beberapa registri dan uji milik hulu di `apps/cms` harus memuat barisnya. Setiap baris di bawah adalah tempat sinkronisasi `git subtree pull` bisa berkonflik. Cara menyelesaikannya: pertahankan kedua garis, lalu jalankan ulang generator. Daftar ini kelak dipindah ke daftar penyimpangan di `AGENTS.md` bagian II.

| Berkas                                                                                                           | Isi penyimpangan                                                                                            | Sejak |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----- |
| `apps/cms/src/modules/index.ts`                                                                                  | Impor dan pendaftaran `sskModule`                                                                           | S1/01 |
| `apps/cms/openapi/awcms-public-api.src.yaml`                                                                     | Tag "Satu Sehat Kobar"                                                                                      | S1/01 |
| `apps/cms/tests/openapi-bundle.test.ts`                                                                          | Tag itu masuk daftar tag tambahan yang sah                                                                  | S1/01 |
| `apps/cms/tests/commerce-migrations-range.test.ts`                                                               | Commerce dibatasi `900`-`8999`; berkas `awcms_ssk_` wajib di `9000`-`9999`                                  | S1/01 |
| `apps/cms/scripts/admin-screen-coverage-ledger.ts`                                                               | `ssk.duty_orders.read` di `NOT_YET_SCREENED` sampai layarnya ada                                            | S1/01 |
| `apps/cms/scripts/data-lifecycle-table-coverage-check.ts`                                                        | Sepuluh tabel `awcms_ssk_*` di `BOUNDED_BY_DESIGN`; retensi menunggu OD-09                                  | S1/01 |
| `apps/cms/tests/data-lifecycle-table-coverage.test.ts`                                                           | Plafon `BOUNDED_BY_DESIGN` 58 menjadi 68                                                                    | S1/01 |
| `apps/cms/scripts/security-readiness.ts`                                                                         | Sepuluh tabel `awcms_ssk_*` di matriks privilese: aplikasi tanpa `DELETE`, tabel tambah-saja tanpa `UPDATE` | S1/01 |
| `apps/cms/src/modules/module-management/domain/sidebar-menu.ts`                                                  | `ssk` ditempatkan di bagian `operations`                                                                    | S1/01 |
| `apps/cms/locales/en.po`, `id.po` dan katalog terkompilasi                                                       | Nama modul "Satu Sehat Kobar"                                                                               | S1/01 |
| `apps/cms/tests/migration-tenant-guc-consistency.test.ts`                                                        | `ssk.actor_id` diizinkan di samping GUC tenant                                                              | S1/01 |
| Dokumen hulu yang menghitung modul, termasuk `apps/cms/.claude/skills/README.md` dan `awcms-new-module/SKILL.md` | Jumlah modul 42, termasuk `ssk`; dihitung ulang setiap sinkronisasi                                         | S1/01 |

Berkas hasil bangkitan (`docs/awcms/*` inventaris, `PROJECT_STATE*`, `fixtures/api-contract/contract-fixtures.json`, bundel OpenAPI) dibangkitkan ulang, tidak digabung dengan tangan.

## Changelog

### 2026-12-18 - v0.1.0

- Daftar awal dari S1/01 (#178).
