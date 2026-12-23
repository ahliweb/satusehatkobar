---
bump: patch
type: fix
impact: public
---

# The keyboard goes on where an action was, and typed text stays

After most actions on the SSK screens the focus fell to the page body, so the next Tab began at the admin menu again (issue #272). The double-submit guard of the platform switches the pressed button off while its request runs, a browser takes the focus from a button that is switched off, drawn again or gone, and nothing gave it back. Thirteen of eighteen actions that were measured with the keyboard lost it.

- After an action the focus is on the same button. If that button is gone it is on another one of the same row, else on the heading of the section, else on the message. "Muat lebih banyak" goes on at the first new row of all nine lists. Clearing a search goes on at the search field.
- The page scrolls to that place when it is out of view, unless it shows the message of the action. A reader who has scrolled on, or has gone on to another field or button, is not pulled back. Only a refusal is still brought into view, and it leaves the keyboard where it is.
- Every form on a page stands still while it is sent. This is new for a new agenda, a changed agenda, an approval flow, a letter template, a new duty order, a decision, and the letters that are issued, uploaded or revoked. Before, a refusal could describe text that had been changed meanwhile, and "Susun versi baru dari ini" replaced the draft that was being sent.
- The rows of a list stay when the next ones cannot be read, with the message and "Coba lagi" below them. Before, the message replaced the rows on eight of the nine lists.
- A draft agenda cannot be proposed or cancelled while its form is open. Before, "Ajukan ke pejabat unit" sent the draft as it was saved and threw the typed text away.
- A unit or a work area that somebody else changed first is read again, and the screen says so. Before, every further save was refused until the page was loaded again.
- Village codes that were typed for one unit are still there after a look at another unit. They are sent with the version they were typed on, so the change of somebody else in between is not overwritten.
- The list of units is read again as far as it was read before. Before, a unit of the second page left the list as soon as it was saved.
- The search for executors in the duty order wizard stays as it was typed while executors are added and removed.
- There is no change to the API, the permissions or the database.
