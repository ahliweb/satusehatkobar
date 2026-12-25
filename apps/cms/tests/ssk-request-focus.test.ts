/**
 * A request about one duty order, or about what waits for the reader, tells the actor
 * context so (issue #308). Without it the context carries every order an official ever
 * handled, and each policy that the request passes through goes over all of them: every
 * answer stays right, and the official's screens slow down year after year. No other test
 * would notice, so this one reads the routes.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { scopesForPermission } from "../src/modules/ssk/domain/scope";
import { SSK_ROLE_IDS } from "../src/modules/ssk/domain/ssk-permissions";

const ROOT = path.resolve(
  import.meta.dir,
  "..",
  "src",
  "pages",
  "api",
  "v1",
  "ssk"
);

/** The arguments of every call of `name` in the routes, one entry for each call. */
function callsOf(name: string): { file: string; args: string }[] {
  return [...new Bun.Glob("**/*.ts").scanSync(ROOT)].sort().flatMap((file) =>
    readFileSync(path.join(ROOT, file), "utf8")
      .split(`${name}(`)
      .slice(1)
      .map((rest) => ({ file, args: rest.slice(0, rest.indexOf(");")) }))
  );
}

/** Whether some role reaches the orders of the steps it holds with this permission. */
function reachesSteps(args: string): boolean {
  const key = args.match(/permissionKey: "([^"]+)"/)?.[1];

  // A permission that is chosen while the route runs may be any.
  return !key || scopesForPermission(key, SSK_ROLE_IDS).includes("langkah");
}

describe("a request says which duty orders it is about", () => {
  test("the scan sees the routes and tells the permissions apart", () => {
    expect(callsOf("enterSskActorContext").length).toBeGreaterThan(50);
    expect(reachesSteps('permissionKey: "ssk.duty_costs.read"')).toBe(true);
    expect(reachesSteps('permissionKey: "ssk.duty_costs.update"')).toBe(false);
    expect(reachesSteps("permissionKey")).toBe(true);
  });

  test("every request that reaches the steps of its reader, but the ones named here", () => {
    expect(
      callsOf("enterSskActorContext")
        .filter(({ args }) => reachesSteps(args) && !/\babout: /.test(args))
        .map(({ file }) => file)
    ).toEqual([
      // A list: any order of the reader may be in it.
      "document-numbers.ts",
      // A letter tells its order only to somebody who may see that order.
      "documents/[documentId]/index.ts",
      "documents/[documentId]/print.ts",
      "documents/[documentId]/revoke.ts",
      "documents/[documentId]/signed-files/[fileId].ts",
      // Reads the orders of others, which the reader's own do not decide.
      "duty-conflicts.ts"
    ]);
  });

  test("and names the id in its own address, the queue the open steps", () => {
    expect(
      callsOf("enterSskActorContext").flatMap(({ file, args }) => {
        const about = args.match(/\babout: (.+)/)?.[1];

        return about ? [[file, about]] : [];
      })
    ).toEqual([
      [
        "approval-tasks/[taskId]/decisions.ts",
        "{ approvalStepId: prepared.taskId }"
      ],
      ["approval-tasks/index.ts", "{ openSteps: true }"],
      [
        "duty-orders/[dutyOrderId]/costs.ts",
        "{ dutyOrderId: prepared.dutyOrderId }"
      ],
      [
        "duty-orders/[dutyOrderId]/documents.ts",
        "{ dutyOrderId: prepared.dutyOrderId }"
      ]
    ]);
  });

  test("of the reads of duty orders, only the list asks for all of them", () => {
    const calls = callsOf("openDutyOrderReadContext");

    expect(calls.length).toBeGreaterThan(3);
    expect(
      calls
        .filter(({ args }) => !/\bprepared\.dutyOrderId\b/.test(args))
        .map(({ file, args }) => [file, /\bnull\b/.test(args)])
    ).toEqual([["duty-orders/index.ts", true]]);
  });
});
