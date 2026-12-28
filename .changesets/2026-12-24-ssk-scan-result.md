---
bump: patch
type: fix
impact: public
---

# The operator learns what the check did with an uploaded scan

In Satu Sehat Kobar the open letter screen kept saying that a scan was being checked after the check had ended. It stopped looking after two minutes without saying so, and it answered a rejection only with "upload another file" (issue #290).

- The open screen tells the result with the number of the letter (REQ-027). A rejected scan says why and what to do: the PDF is locked, it carries a script, a form or an attachment, it is damaged, or the scanner found a threat in it. The code of the check stays in the database and in the log of the job.
- The page looks for the result for 15 minutes after an upload, which is when the monitoring calls a scan late, and it says so when it stops.
- A replacement for a scan that is in force is shown below it, while it waits and when it is rejected. The old scan stays in force until the replacement is clean.
- The scan job does not judge the files of a revoked letter. The screen, the signal `scan_pending` and the exit export no longer wait for them. The export still leaves such a file out and names it in its manifest.
- The API answers gain two fields: `replacement` on a letter and `rejectionReason` on a signed file. There is no migration and no new permission. No scanner is installed on any server yet.
