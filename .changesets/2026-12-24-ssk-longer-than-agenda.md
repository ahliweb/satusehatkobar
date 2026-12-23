---
bump: patch
type: fix
impact: public
---

# A duty order that lasts longer than its agenda is noticed

A duty order can be made from a confirmed agenda, and its dates can be changed afterwards. Nobody was told when it became longer than the agenda that an officer had confirmed (issue #281): the wizard said only that the duty order comes from an agenda, and the review of an approval step said nothing about it.

- The detail of a duty order and the review of an approval step show the dates of its agenda, also to a reader who may not open that agenda (REQ-005). The answer of the API carries them as `agendaPeriod`, read from the copy that the duty order already keeps.
- The last step of the wizard and the review warn when the duty order lasts more days than its agenda, with the dates and the number of days of both. It is a warning only: the duty order can still be submitted and decided.
- Nothing new is stored, and no permission changes.
