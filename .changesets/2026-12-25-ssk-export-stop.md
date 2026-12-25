---
bump: patch
type: fix
impact: public
---

# A stopped exit export no longer leaves its confidential folder behind

`bun run ssk:export` of Satu Sehat Kobar writes a folder with costs and full employee numbers. The deployment guide promised that one Ctrl-C removes it and leaves a failed row in the audit (issue #312). That did not always happen. Measured on five years of synthetic data with a real terminal, 3 of 5 runs left up to 4,110 files and no failed row. In a container, started as the guide describes, 1 of 3 runs left 13,786 files, and 2 of 3 runs whose terminal was lost left more than 15,000.

- One Ctrl-C can reach the export twice, because the terminal signals the whole group and `bun run` passes the signal on once more. The second one ended the process during the clean-up. The export now lives until its folder is removed and its audit row is written, however many signals follow, and no other export starts before that. A lost terminal (SIGHUP) stops it in the same way instead of killing it.
- `Ctrl-\` ended the export at once. A server that keeps core dumps then also kept its memory, with the rows it held, on its own disk. It is now a stop like Ctrl-C.
- The check of the finished folder is the longest step on a slow disk. A stop now ends it at the next file.
- A stopped export names its folder at once. Its last line says what became of the folder: removed, left behind, or kept because the export had already ended.
- A folder that cannot be removed, for example on a volume that no longer takes writes, is named to the operator, and the failed row in the audit carries the status `folder_left`. Before, the failed row was missing in that case.
- A failure that the audit could not record is told to the operator. When the database went away, the command showed only the error of the database driver and said nothing about the folder.
- An export that is started while another one runs is skipped and writes nothing. It ended with code 0, the code of a complete export; it now ends with 1.
- An export that runs to its end writes the same folder, audit rows and exit code as before. No migration, permission, route or setting changes.
