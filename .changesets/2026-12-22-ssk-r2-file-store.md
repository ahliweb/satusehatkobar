---
bump: minor
type: content
impact: public
---

# Keep signed scans in a private bucket

The signed scans can now live in a private bucket behind the S3 API instead of a directory of the server (OD-25, ADR-SSK-0015). The owner chose Cloudflare R2. The bucket and its keys do not exist yet: creating them is a step of the owner (`docs/ssk/penerapan.md`, section 12).

- New variables: `SSK_FILE_STORE_S3_ENDPOINT`, `SSK_FILE_STORE_S3_BUCKET`, `SSK_FILE_STORE_S3_ACCESS_KEY_ID` and `SSK_FILE_STORE_S3_SECRET_ACCESS_KEY`. A part of them, or any of them next to `SSK_FILE_STORE_DIR`, means no store: uploads and downloads answer 503, and `bun run config:validate` fails.
- `ops/ssk/object-store.override.yaml` hands the web application a pair of keys that writes, and the scan and the export a pair that only reads.
- `bun run ssk:file-store:check` proves a bucket before it is used: of two writers of one key exactly one wins, and a missing file is told from a failure. With `--read-only` it proves that a pair cannot write.
- An upload and a download call the store outside the database transaction, so a slow store no longer holds a connection.
- `ssk:files:scan` rejects a missing file only after the store has shown another file of the same tenant. An empty or a wrong store stops the run instead of rejecting every waiting scan for good.
