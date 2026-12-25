---
bump: patch
type: fix
impact: public
---

# An exit export of many years no longer runs out of memory

`bun run ssk:export` of Satu Sehat Kobar read every row of its 22 tables into memory before it wrote the first file (issue #314). On five years of synthetic data that took up to 2.8 GiB, and a container limited to 1 GiB killed it. A process that is killed removes nothing: the folder with costs and full employee numbers stayed behind, and the audit only knew that the export had started.

- The rows are now read 500 at a time from one snapshot of the database, and each batch is on the disk before the next one is asked for. The same export ends in a container with 384 MiB; 256 MiB is too little.
- The check of a folder, which is `bun run ssk:export:verify` and the last step of every export, read the files in the order of the directory, and most of them twice. It now reads them by their place on the disk, and only tables, letters and approval rounds with their parts a second time. A folder that was not cached took 36 minutes to check and now takes 2.
- The folder is the same byte for byte, except for the id and the time of the export in its manifest. No migration, permission, route or setting changes.
