---
bump: patch
type: fix
impact: public
---

# The SSK screens tell the reader what became of every action

Some refusals never reached the reader, and many messages were written on a part of the page that was not on the screen (issue #266). In the duty order wizard the answer to "Ajukan ST" stood 858 px above the window at 1280 px, and 2,241 px at 360 px.

- The wizard names an executor whom the server refuses, marks their row and links to it, when the step is saved and when the order is submitted. Before, the save button seemed to do nothing, or the last step asked for "at least one executor" while the list was full, and the order could not be submitted until the page was loaded again.
- An executor who was taken off the list stays off it while their cost lines are deleted and saved.
- The last step names each step that holds a change nobody saved, and the order can be submitted only after it is saved. Before, the order was submitted without that change.
- A refused cost is explained in words that fit it. A price that made a line too large was called a decimal error, and a refused total was a request to check marked fields while none was marked.
- A refusal that marks no field stands on its own above the form. Before, every one of them began with the request to check the marked fields.
- The clash check of the last step runs again after a submission of an order that had changed, where it stayed at "Memuat…", and a late answer about the old dates no longer replaces the new one.
- A refusal that comes after its dialog was closed, or while the dialog asks about another row, is told on the page with the name of what was not done. An answer about one row no longer closes the dialog of another, and what it says waits until that dialog is closed, because a screen reader is not told what is written below an open one.
- What was done or refused is scrolled into view below the top bar of the admin. The same holds for a field that a link in an error summary leads to; the bar covered some of them.
- A step of the wizard starts at its heading, and the keyboard stays in the step when it is drawn again. An answer that comes late does not pull back a reader who scrolled on.
- A draft can be cancelled right after one of its steps was saved. Before, the page still sent the version from before the save, so the cancellation was refused and the typed reason was lost.
- On the units page a form stands still while it is being saved, so a refusal about one unit no longer shows in the form of another, and the work area on the screen belongs to the unit that is chosen.
- The contract-mock browser tests now run with the top bar and the sidebar of the admin. There is no change to the API, the permissions or the database.
