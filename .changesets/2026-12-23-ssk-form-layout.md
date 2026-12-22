---
bump: patch
type: fix
impact: public
---

# The forms, buttons and dialogs of the SSK screens follow the design on wide screens

On a wide screen a label could stand on another line than its field, the five steps of the duty order wizard were stacked and numbered twice, and most buttons looked like the main button (issue #265). Each screen placed its own labels and fields loose in a form that flows sideways, and the styles of the wizard were written as attributes, which the page policy of the platform refuses.

- A label stands directly above its field, and the hint and the error stand directly below it. A checkbox or a radio button stands left of its name.
- One button of a form or dialog looks like the main button. "Ajukan ST" and "Buat ST" now do; removing, adding and going back no longer do.
- A dialog is at most 36 rem wide, and its close button comes before its confirm button on every screen.
- The links in the error summary of the units screen can be read again; their contrast was 1.07.
- The members table of the wizard shows the team leader and the actions each under its own heading.
- The search fields of the agendas and the duty orders say what they search in their label, in place of a hint.
- All SSK screens build their forms with one shared kit. The contract-mock browser tests now run under the page policy of the platform and measure the layout at 1280 and 360 px.
