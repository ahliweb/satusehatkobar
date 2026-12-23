---
bump: patch
type: fix
impact: public
---

# Text with characters nobody can see is refused, and a pasted text is cleaned

Any text could carry characters that nobody can see (issue #276, REQ-081). A mark that turns the direction of the writing around could make the title of a duty order read differently on the official's screen than it was stored. A letter written as two characters made two equal codes different, so the same code could be added twice and a search missed it. A NUL character ended a request with a server error instead of a refusal that can be corrected.

- Every write of the SSK API, every search and the plan of `bun run ssk:bootstrap` go through one shared check. Control characters, marks of the writing direction, characters without width and halves of a surrogate pair are refused with `400 VALIDATION_ERROR`. `details.fields` names the field, the code `HIDDEN_CHARACTER` and the position, and never repeats the text.
- Line breaks and tabs are taken in the four texts of several lines: the description of an agenda, the task and the basis of a duty order, and a reason. The contract marks them with `x-multiline`. A line break that a form sends as two characters is stored as one. A joined emoji is taken everywhere.
- The screens show the words of the server at the field, with the place. The six forms that ask for a reason said only how long a reason must be, or that something failed, and a refused search looked like a list that could not be loaded.
- Every text is stored in one form of each letter (Unicode NFC).
- A text that is pasted on an SSK screen is cleaned in front of the writer, with the number of characters below the field, and undo takes the paste back. An ordinary paste goes in without a notice.
- A request body that is not valid UTF-8, or that is nested more than eight levels deep, is refused.
- Texts that were stored before are not changed. When one of them holds such a character, the next save of that form names the place to type again.
- Not covered: letters of other scripts that look like Latin ones, and the names that are written on the screens of the platform.
- There is no migration and no new permission.
