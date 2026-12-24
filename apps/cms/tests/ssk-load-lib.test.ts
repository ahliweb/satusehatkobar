/**
 * The pure parts of the load test (`tests/load/ssk-load-lib.ts`, issue S1/23): the
 * guard that keeps it on this machine, the stage syntax, the statistics and the
 * statement about NFR-01. No server, no database.
 */
import { describe, expect, test } from "bun:test";

import {
  DEFAULT_STAGES,
  NFR_01_P95_MS,
  UNDECIDED,
  assertLoopbackBaseUrl,
  assertLoopbackDatabaseUrl,
  nfr01Statement,
  parseStage,
  percentile,
  pickWeighted,
  renderOneByOne,
  renderReport,
  splitHistory,
  summarize,
  summarizeStage,
  type Sample
} from "./load/ssk-load-lib";

describe("the loopback guard", () => {
  test.each([
    "http://127.0.0.1:4321",
    "http://localhost:4321/",
    "http://[::1]:4321",
    "http://127.0.0.5:80"
  ])("accepts %s", (url) => {
    expect(() => assertLoopbackBaseUrl(url)).not.toThrow();
  });

  test.each([
    "https://ssk-staging.dinkes.top",
    "https://ssk.dinkes.top",
    "http://192.168.1.10:4321",
    "http://10.0.0.1",
    "http://example.test",
    "http://127.0.0.1.example.test",
    "https://127.0.0.1:4321",
    "not a url",
    ""
  ])("refuses %s", (url) => {
    expect(() => assertLoopbackBaseUrl(url)).toThrow();
  });

  test("refuses a database that is not local", () => {
    expect(() =>
      assertLoopbackDatabaseUrl("postgres://u:p@127.0.0.1:5432/awcms")
    ).not.toThrow();
    expect(() =>
      assertLoopbackDatabaseUrl("postgres://u:p@db.example.test:5432/awcms")
    ).toThrow();
    expect(() => assertLoopbackDatabaseUrl("")).toThrow();
  });
});

describe("the stage syntax", () => {
  test("reads name:rate:seconds", () => {
    expect(parseStage("peak:1.5:60")).toEqual({
      name: "peak",
      rate: 1.5,
      seconds: 60
    });
  });

  test.each([
    "peak",
    "peak:1.5",
    "Peak:1:1",
    "peak:0:10",
    "peak:-1:10",
    "peak:5000:10",
    "peak:1:0",
    "peak:1:99999",
    "peak:x:10"
  ])("refuses %s", (text) => {
    expect(() => parseStage(text)).toThrow();
  });

  test("the defaults are the three sizes of system-design section 6", () => {
    expect(DEFAULT_STAGES.map((stage) => stage.rate)).toEqual([1.5, 15, 150]);
  });
});

describe("the statistics", () => {
  test("nearest-rank percentile", () => {
    const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 95)).toBe(100);
    expect(percentile(sorted, 10)).toBe(10);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 99)).toBe(7);
  });

  test("a summary separates answers, refusals and requests with no answer", () => {
    const samples: Sample[] = [
      { operation: "a", status: 200, ms: 10 },
      { operation: "a", status: 200, ms: 30 },
      { operation: "a", status: 429, ms: 5 },
      { operation: "a", status: 0, ms: 2000 },
      { operation: "b", status: 200, ms: 1 }
    ];
    const summary = summarize("a", samples);

    expect(summary).toMatchObject({
      count: 4,
      ok: 2,
      failed: 2,
      limited: 1,
      noAnswer: 1,
      max: 2000
    });
    expect(summarize("missing", samples).count).toBe(0);
  });

  test("a stage keeps its operations sorted and totals them", () => {
    const result = summarizeStage(
      { name: "peak", rate: 1.5, seconds: 10 },
      15,
      [
        { operation: "z", status: 200, ms: 4 },
        { operation: "a", status: 200, ms: 8 }
      ],
      10.04
    );

    expect(result.summaries.map((summary) => summary.operation)).toEqual([
      "a",
      "z"
    ]);
    expect(result.overall.count).toBe(2);
    expect(result.elapsedSeconds).toBe(10);
  });

  test("weighted choice follows the weights and stays in range", () => {
    expect(pickWeighted([1, 0, 0], 0.99)).toBe(0);
    expect(pickWeighted([0, 1], 0)).toBe(1);
    expect(pickWeighted([1, 1], 0.49)).toBe(0);
    expect(pickWeighted([1, 1], 0.5)).toBe(1);
    expect(pickWeighted([1, 1], 0.9999999)).toBe(1);
  });
});

describe("the history of finished orders", () => {
  test("half of it goes to the first institution, the rest is spread evenly", () => {
    const shares = splitHistory(4000, 20);
    const others = shares.slice(1);

    expect(shares[0]).toBe(2000);
    expect(others).toHaveLength(19);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBe(4000);
    expect(Math.max(...others) - Math.min(...others)).toBeLessThanOrEqual(1);
  });

  test.each([
    [0, 3, [0, 0, 0]],
    [5, 2, [3, 2]],
    [10, 1, [10]]
  ])("%d orders over %d institutions", (total, institutions, shares) => {
    expect(splitHistory(total, institutions)).toEqual(shares);
  });
});

describe("the reads one at a time", () => {
  const row = (reader: string, ms: number, status = 200) => ({
    reader,
    summary: summarize("list", [{ operation: "list", status, ms }])
  });

  test("a table with the reader of each, and a sentence when none is above the target", () => {
    const text = renderOneByOne([row("head", 20), row("employee", 500)], 20);

    expect(text).toContain("20 times");
    expect(text).toContain("| head | list | 20 | 20 | 20 | 0 |");
    expect(text).toContain("| employee | list | 500 | 500 | 500 | 0 |");
    expect(text).toContain(
      "None of the 2 reads has a p95 above 500 ms (NFR-01, OD-12) in this local measurement."
    );
  });

  test("those above the target are named", () => {
    expect(
      renderOneByOne([row("head", 20), row("employee", 500.1)], 20)
    ).toContain("1 of the 2 reads has a p95 above 500 ms: employee list.");
    expect(
      renderOneByOne([row("head", 900), row("employee", 800)], 20)
    ).toContain(
      "2 of the 2 reads have a p95 above 500 ms: head list, employee list."
    );
  });

  test("a read that was refused is said to be one, whatever its time", () => {
    const text = renderOneByOne([row("head", 3, 503), row("employee", 4)], 20);

    expect(text).toContain("| head | list | 3 | 3 | 3 | 1 |");
    expect(text).toContain("Not every request answered 2xx: head list.");
  });
});

describe("the statement about NFR-01", () => {
  const stage = (name: string, p95: number) =>
    summarizeStage(
      { name, rate: 1, seconds: 1 },
      1,
      [{ operation: "a", status: 200, ms: p95 }],
      1
    );

  test("sets the measured p95 beside the number the owner decided", () => {
    expect(nfr01Statement(stage("peak", 120))).toContain(
      `${NFR_01_P95_MS} ms at 200 active users (OD-12), below`
    );
    expect(nfr01Statement(stage("burst", 900))).toContain("above");
  });

  test("a stage with failed requests is not compared with the target", () => {
    const result = summarizeStage(
      { name: "peak", rate: 1, seconds: 1 },
      2,
      [
        { operation: "a", status: 200, ms: 5 },
        { operation: "a", status: 500, ms: 6 }
      ],
      1
    );
    const text = nfr01Statement(result);

    expect(text).toContain("NOT comparable");
    expect(text).toContain("1 of 2");
    expect(text).not.toContain("below the target");
    expect(
      summarize("a", [{ operation: "a", status: 500, ms: 1 }]).failures
    ).toEqual({ "500": 1 });
  });

  test("the stress stage has no target and says so", () => {
    const text = nfr01Statement(stage("stress", 900));

    expect(text).toContain(UNDECIDED);
    expect(text).not.toContain("below");
    expect(text).not.toContain("above");
  });

  test("the report says in its header that it is a local measurement", () => {
    const text = renderReport({
      startedAt: "2026-12-18T00:00:00Z",
      build: "build",
      machine: "machine",
      baseUrl: "http://127.0.0.1:1",
      activeUsers: 200,
      data: { orders: 3 },
      stages: [stage("peak", 10)],
      warmupSeconds: 5
    });

    expect(text).toContain("LOCAL measurement");
    expect(text).toContain("not the capacity of staging or production");
    expect(text).toContain("orders 3");
  });
});
