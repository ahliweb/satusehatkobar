---
bump: patch
type: fix
impact: public
---

# Table titles use the width of a narrow screen

Below 768 px the lists of the Satu Sehat Kobar screens become cards, but the title of the list stayed as narrow as its longest word and folded into up to five lines beside an empty space (REQ-037, issue #253).

- The title now takes the width of the cards, at most two lines at 360 px. Nothing changes on a wide screen.
- The fix is in the table builder of the module (`tableCaption` in `ssk-ui-kit.ts`). The style sheets of the platform are not changed; the booking screens carry a rule of their own for the same effect.
