---
bump: patch
type: fix
impact: public
---

# The agenda and duty order forms offer only the units the server accepts

In Satu Sehat Kobar the forms for a new agenda and a new duty order listed every unit the reader could read, for most staff the whole institution. The server accepts only the unit a person works in and the units below it, so any other choice was refused after the form had been filled in (issue #296).

- Both forms list the active units for which the reader may create one, and the only unit there is, is chosen already (REQ-001, REQ-006). An account that is not registered as working in an active unit reads why and who arranges it, in place of the form.
- Once the unit of a confirmed agenda is closed, its page says that no new duty order can be created for it, instead of offering one that is refused (REQ-005). A draft of that unit can still be changed.
- The edit form of an agenda says again when the units could not be loaded. That message used to be wiped at once.
- `GET /api/v1/ssk/units` takes `mayCreate=agenda|duty_order`, and every agenda carries `unitActive`. Who may create an agenda or a duty order does not change. There is no migration and no new permission.
