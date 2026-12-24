/**
 * Texts that a field of Satu Sehat Kobar has to cope with (REQ-081, ALG-013 of
 * docs/ssk/algoritma.md). One list for the library, the API and the screens, so that
 * no path is tested with fewer of them. Every value is made up.
 *
 * Characters nobody can see are written as escapes: in this file, too, they would
 * otherwise be invisible.
 */

/** Taken as it is, or refused at this place, counted in code points from 0. */
export type Verdict = "taken" | number;

export type HostileText = {
  name: string;
  text: string;
  /** The answer of a field of one line. */
  line: Verdict;
  /** The answer of a field of several lines. */
  lines: Verdict;
  /**
   * What pasting it leaves in a field of several lines. A field of one line has a space
   * where this has a line break or a tab.
   */
  left: string;
};

const refused = (
  name: string,
  text: string,
  at: number,
  left: string
): HostileText => ({ name, text, line: at, lines: at, left });
const taken = (name: string, text: string): HostileText => ({
  name,
  text,
  line: "taken",
  lines: "taken",
  left: text
});
/** Refused where a single line is asked for, taken where there may be several. */
const linesOnly = (name: string, text: string, at: number): HostileText => ({
  name,
  text,
  line: at,
  lines: "taken",
  left: text
});

export const HOSTILE_TEXTS: readonly HostileText[] = [
  // --- control characters
  refused("a NUL", "Rapat\u0000 koordinasi", 5, "Rapat koordinasi"),
  refused(
    "a terminal escape sequence",
    "Rapat \u001b[31mkoordinasi",
    6,
    "Rapat [31mkoordinasi"
  ),
  refused("a backspace", "Rapat\u0008 koordinasi", 5, "Rapat koordinasi"),
  refused("a DEL", "Rapat koordinasi\u007f", 16, "Rapat koordinasi"),
  refused("a C1 control", "Jum\u0092at", 3, "Jumat"),
  refused(
    "a next line control",
    "Rapat\u0085koordinasi",
    5,
    "Rapat\nkoordinasi"
  ),
  // A form of HTML writes a line break as these two characters.
  {
    name: "a header injection",
    text: "Rapat\r\nSet-Cookie: contoh=1",
    line: 5,
    lines: "taken",
    left: "Rapat\nSet-Cookie: contoh=1"
  },
  refused(
    "a carriage return on its own",
    "Rapat\rkoordinasi",
    5,
    "Rapat\nkoordinasi"
  ),
  refused(
    "the line break of a word processor",
    "Rapat\u000bkoordinasi",
    5,
    "Rapat\nkoordinasi"
  ),
  refused("a form feed", "Rapat\u000ckoordinasi", 5, "Rapat\nkoordinasi"),
  refused("a line separator", "Rapat\u2028koordinasi", 5, "Rapat\nkoordinasi"),
  refused(
    "a paragraph separator",
    "Rapat\u2029koordinasi",
    5,
    "Rapat\nkoordinasi"
  ),
  linesOnly("a line break", "Rapat\nkoordinasi", 5),
  linesOnly("a tab", "Rapat\tkoordinasi", 5),

  // --- the direction of the writing
  refused(
    "a right-to-left override",
    "Rapat \u202eisanidrook",
    6,
    "Rapat isanidrook"
  ),
  refused(
    "an embedding that ends",
    "Rapat \u202bkoordinasi\u202c",
    6,
    "Rapat koordinasi"
  ),
  refused(
    "an isolate that ends",
    "Rapat \u2066koordinasi\u2069",
    6,
    "Rapat koordinasi"
  ),

  // --- no width
  refused(
    "a zero width space",
    "Rapat\u200b koordinasi",
    5,
    "Rapat koordinasi"
  ),
  refused(
    "a zero width non-joiner",
    "Rapat\u200ckoordinasi",
    5,
    "Rapatkoordinasi"
  ),
  refused(
    "a byte order mark in front",
    "\ufeffRapat koordinasi",
    0,
    "Rapat koordinasi"
  ),
  refused(
    "a byte order mark at the end",
    "Rapat koordinasi\ufeff",
    16,
    "Rapat koordinasi"
  ),
  refused("a joiner between two letters", "Ra\u200dpat", 2, "Rapat"),
  refused("a joiner after an emoji", "\u{1f469}\u200d", 1, "\u{1f469}"),
  refused(
    "a joiner between an emoji and a letter",
    "\u{1f469}\u200da",
    1,
    "\u{1f469}a"
  ),
  refused(
    "two joiners between two emoji",
    "\u{1f469}\u200d\u200d\u{1f467}",
    1,
    "\u{1f469}\u{1f467}"
  ),
  // The place counts characters, not the two halves of an emoji.
  refused(
    "a zero width space after two emoji",
    "\u{1f600}\u{1f600}\u200b",
    2,
    "\u{1f600}\u{1f600}"
  ),

  // --- half of a pair
  refused("a high surrogate on its own", "Rapat \ud83d", 6, "Rapat "),
  refused("a low surrogate on its own", "\ude00Rapat", 0, "Rapat"),

  // --- text that must stay what it is
  taken("a family", "\u{1f469}\u200d\u{1f469}\u200d\u{1f467}"),
  taken("a skin tone", "\u{1f469}\u{1f3fd}\u200d\u2695\ufe0f"),
  taken("a flag", "\u{1f3f3}\ufe0f\u200d\u{1f308}"),
  taken("an apostrophe and a quotation mark", `Jum'at "contoh" O’Contoh`),
  taken("accents and signs", "Café, 25 °C, 10 m², ½ hari"),
  taken("Arabic", "محمد"),
  taken("Javanese", "ꦕꦺꦴꦤ꧀ꦠꦺꦴ"),
  // Accepted on purpose: names and foreign words are legitimate (THR-029).
  taken("a Cyrillic letter that looks Latin", "R\u0430pat"),

  // --- markup and code: harmless as long as it stays text
  taken("a script element", "<script>alert(1)</script>"),
  taken("an element that breaks out", `"><img src=x onerror=alert(1)>`),
  taken("the end of a script", "</script><b>contoh"),
  taken("a script address", "javascript:alert(1)"),
  taken("an address with a login", "https://contoh:contoh@example.test/"),
  taken("a formula", `=HYPERLINK("https://example.test";"contoh")`),
  taken("an SQL quote", "Contoh'); SELECT 1;--"),
  taken("a search pattern", "100%_\\"),
  taken("a template expression", "{{7*7}} ${7*7}"),
  taken("an XML entity", `<!DOCTYPE a [<!ENTITY b SYSTEM "contoh">]><a>&b;</a>`)
];
