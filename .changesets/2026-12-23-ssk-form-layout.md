---
bump: patch
type: fix
impact: public
---

# The forms, buttons and dialogs of the SSK screens follow the design on wide screens

On a wide screen a label could stand on another line than its field, the five steps of the duty order wizard were stacked and numbered twice, and most buttons looked like the main button (issue #265). Each screen placed its own labels and fields loose in a form that flows sideways, and the styles of the wizard were written as attributes, which the page policy of the platform refuses.

- A label stands directly above its field, and the hint and the error stand directly below it. A checkbox or a radio button stands left of its name.
- One button of a form or dialog looks like the main button. "Ajukan ST" and "Buat ST" now do; removing, adding and going back no longer do.
- A dialog is at most 36 rem wide, and its main button is its last one on every screen.
- A link drawn as a button is one box with its name in the middle. On the letters pages it broke over two lines or stood in a corner of its frame.
- The month buttons, the calendar and the list of the agendas no longer touch, and neither do the buttons of the wizard and of an agenda that is being edited.
- A list inside a table cell starts at the left on a narrow screen.
- The links in the error summary of the units screen can be read again; their contrast was 1.07.
- The members table of the wizard shows the team leader and the actions each under its own heading.
- The search fields of the agendas and the duty orders say what they search in their label, in place of a hint.
- The letters pages name every status of a duty order in words, with the same colour and icon as the duty order pages. An order in review was shown as `in_review`, and a revoked one with a check mark.
- The office and the unit of an official are labelled "Jabatan" and "Unit". They were labelled "Kantor" and "Satuan", which mean an office building and a unit of measure.
- All SSK screens build their forms with one shared kit. The contract-mock browser tests now run under the page policy of the platform and measure the layout at 1280 and 360 px.
