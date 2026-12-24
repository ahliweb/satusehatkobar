---
bump: patch
type: fix
impact: public
---

# A duty order becomes signed when the scan of its ST is clean

In Satu Sehat Kobar only the document moved to `signed`. Its duty order stayed `issued` for good, so the status filter "Ditandatangani" of the list was always empty (issue #288).

- A clean scan of an ST now signs its duty order in the same transaction, and the timeline of the order says when (REQ-027). The scan of a travel order signs that letter only.
- An upload of a better scan while the first one was being judged could end in a deadlock, and one of the two failed. The scan job now takes its locks in the same order as the upload, the issue and the revocation.
- Migration 9034: the database lets nobody but the scan job write that status, and only together with the ST. The job writes no other status and no other column of a duty order. Orders whose ST was signed before the migration are corrected once.
- Replace the `jobs` image together with `cms`: the old job cannot finish the scan of an ST on the new schema. The file then stays pending and is examined again.
- No scanner is installed on any server yet, and no permission changes.
