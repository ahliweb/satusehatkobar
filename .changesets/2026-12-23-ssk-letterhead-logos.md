---
bump: minor
type: content
impact: public
---

# Print the regional logo and the logo of an institution on the letterhead

The letterhead of duty orders and travel orders had no logo, and paper with a preprinted letterhead does not work either, because the application prints its own letterhead over it. The owner decided on 23 December 2026 that the administrators upload the logos (OD-30, issue #251, REQ-080).

- The page "Unit dan pejabat" has a new section, "Logo kop surat". The administrator of the health office (dinas) uploads the regional logo, printed at the left of every letter. The administrator of a health centre, hospital, pharmacy or laboratory uploads the logo of that institution, printed at the right of its own letters. A logo is a PNG or JPEG file of at most 1 MB and 4000 pixels per side.
- A letter carries the logos that are in force when it is issued. Replacing a logo or taking it off does not change a letter that was already issued, and a letter that was issued without a logo stays without one.
- The exit export carries every logo as a picture and writes format version 4. `ssk:export:verify` still checks folders of versions 1 to 3.
- Before a deployment is used again: migration 9033. There is no new permission. No logo comes with the application: the health office provides the official files and the administrators upload them (`docs/ssk/proses-dan-sop.md`, SOP-010).
