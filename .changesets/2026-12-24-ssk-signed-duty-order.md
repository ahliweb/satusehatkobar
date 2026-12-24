---
bump: patch
type: fix
impact: public
---

# A duty order becomes signed when the scan of its ST is clean

In Satu Sehat Kobar only the document moved to `signed`. Its duty order stayed `issued` for good, so the status filter "Ditandatangani" of the list was always empty (issue #288).

- A clean scan of an ST now signs its duty order in the same transaction, and the timeline of the order says when (REQ-027). A letter screen that is open at that moment shows it without a reload. The scan of a travel order signs that letter only.
- An upload of a better scan while the first one was being judged could end in a deadlock, and one of the two failed. The scan job no longer takes its locks against the order of the upload and the revocation.
- Migration 9034: the database refuses that status from any user request, and an ST and its duty order are signed together or not at all. The job writes no other status and no other column of a duty order. Orders whose ST was signed before the migration are corrected once.
- Replace the `jobs` image together with `cms`: the old job cannot finish the scan of an ST on the new schema. The file then stays pending, the files behind it wait too, and all of them are examined once the new job runs.
- No scanner is installed on any server yet, and no permission changes.
