/**
 * Rule 15 of docs/ssk/ux.md: an SSK screen binds its actions through `ssk-ui-kit.ts`,
 * which gives the keyboard back when an action has ended. The functions of the same name
 * in the platform's `admin-form-client.ts` only switch the pressed button off and on
 * again, so a screen that binds through those leaves a reader with a keyboard nowhere.
 *
 * This is a source contract. Where the keyboard goes on is proved in a browser, by
 * `tests/ssk-mock/ssk-focus.e2e.ts`.
 */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

const FOLDER = "src/lib/ui";
const IMPORT = /import\s+([^;]+?)\s+from\s+"([^"]+)"/g;
const BINDS = /\*|\bon(Action|Submit|SubmitAll)\b/;

const files = readdirSync(FOLDER)
  .filter((name) => /^ssk-.*\.ts$/.test(name))
  .sort();

/** The files that take a function that binds an action from this module. */
const bindThrough = (module: string): string[] =>
  files.filter((name) =>
    [...readFileSync(`${FOLDER}/${name}`, "utf8").matchAll(IMPORT)].some(
      ([, names, from]) => from === module && BINDS.test(names!)
    )
  );

test("only the kit binds an action with the functions of the platform", () => {
  expect(bindThrough("./admin-form-client")).toEqual(["ssk-ui-kit.ts"]);
});

test("the screens bind their actions through the kit", () => {
  // So the scan above also finds a function that is imported by its name.
  expect(bindThrough("./ssk-ui-kit").length).toBeGreaterThan(12);
});
