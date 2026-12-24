/**
 * Pure parts of the Satu Sehat Kobar load test (`bun run ssk:load`, issue S1/23):
 * the loopback guard, the stage syntax, percentiles, the summary of a stage and the
 * Markdown report. No network, no database and no clock of its own, so
 * `tests/ssk-load-lib.test.ts` can prove them without a server.
 *
 * ## What the numbers mean
 *
 * The load test measures one build on one machine: the application, PostgreSQL in a
 * container and this load generator share the host. The result is a LOCAL
 * MEASUREMENT of that setup, never the capacity of staging or production, and the
 * report says so in its own header. Where a target has not been decided by the owner,
 * the report prints the placeholder `(ditetapkan pemilik; belum ditetapkan)` and no
 * pass or fail verdict.
 */

/** The marker the specification uses for a value nobody has decided. */
export const UNDECIDED = "(ditetapkan pemilik; belum ditetapkan)";

/**
 * NFR-01 as decided by the owner (OD-12, 17 December 2026): p95 of the read API,
 * 500 ms, at 200 active users. Nothing else in this file is a target.
 */
export const NFR_01_P95_MS = 500;
export const NFR_01_ACTIVE_USERS = 200;

/**
 * The load test only ever talks to a server on this machine. There is no flag to
 * widen it: staging and production are measured by the owner's operators from a
 * runbook step, never by this tool.
 */
export function assertLoopbackBaseUrl(raw: string): URL {
  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw new Error(`The base URL is not a URL: ${raw}`);
  }

  if (url.protocol !== "http:") {
    throw new Error(
      "The load test talks plain HTTP to a local build only; refusing a non-http base URL."
    );
  }

  const host = url.hostname;
  const loopback =
    host === "localhost" ||
    host === "[::1]" ||
    host === "::1" ||
    /^127(\.\d{1,3}){3}$/.test(host);

  if (!loopback) {
    throw new Error(
      "The load test runs against a local build only (127.0.0.1, localhost or ::1); refusing another host."
    );
  }

  return url;
}

/** The database must be local too: this tool seeds it with synthetic rows. */
export function assertLoopbackDatabaseUrl(raw: string): void {
  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw new Error("The database URL is not a URL.");
  }

  const host = url.hostname;
  const loopback =
    host === "localhost" ||
    host === "[::1]" ||
    host === "::1" ||
    /^127(\.\d{1,3}){3}$/.test(host);

  if (!loopback) {
    throw new Error(
      "The load test seeds synthetic rows and may only use a local database (127.0.0.1, localhost or ::1)."
    );
  }
}

export type StageSpec = {
  /** A short name, `peak`, `burst`, `stress`. */
  name: string;
  /** Requests per second, an open-loop arrival rate. */
  rate: number;
  /** How long the arrivals last, in seconds. */
  seconds: number;
};

/**
 * `name:rate:seconds`, for example `peak:1.5:60`. The three default stages come from
 * `docs/ssk/system-design.md` section 6 (peak hour, a burst of ten times, and the
 * ten-times-burst limit where the interactive queue is expected to run out).
 */
export function parseStage(text: string): StageSpec {
  const parts = text.split(":");

  if (parts.length !== 3) {
    throw new Error(`A stage is name:rate:seconds, not "${text}".`);
  }

  const [name, rateText, secondsText] = parts as [string, string, string];
  const rate = Number(rateText);
  const seconds = Number(secondsText);

  if (!/^[a-z][a-z0-9_-]{0,23}$/.test(name)) {
    throw new Error(`The stage name "${name}" is not a short lower-case word.`);
  }

  if (!Number.isFinite(rate) || rate <= 0 || rate > 2000) {
    throw new Error(
      `The rate of stage ${name} must be between 0 and 2000 per second.`
    );
  }

  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 3600) {
    throw new Error(
      `The duration of stage ${name} must be between 0 and 3600 seconds.`
    );
  }

  return { name, rate, seconds };
}

/** The three stages the report is built from when no `--stage` is given. */
export const DEFAULT_STAGES: readonly StageSpec[] = [
  { name: "peak", rate: 1.5, seconds: 60 },
  { name: "burst", rate: 15, seconds: 30 },
  { name: "stress", rate: 150, seconds: 30 }
];

/** Nearest-rank percentile of an ascending array; 0 for an empty one. */
export function percentile(
  sortedAscending: readonly number[],
  p: number
): number {
  if (sortedAscending.length === 0) {
    return 0;
  }

  const rank = Math.ceil((p / 100) * sortedAscending.length);
  const index = Math.min(sortedAscending.length - 1, Math.max(0, rank - 1));

  return sortedAscending[index]!;
}

export type Sample = {
  operation: string;
  /** HTTP status, or 0 when the request failed before an answer (timeout, reset). */
  status: number;
  /** Milliseconds from sending the request to reading the whole body. */
  ms: number;
};

export type OperationSummary = {
  operation: string;
  count: number;
  /** 2xx answers. */
  ok: number;
  /** Everything else, with `0` (no answer) counted separately in `noAnswer`. */
  failed: number;
  noAnswer: number;
  /** 429, counted inside `failed` and shown on its own: a limiter, not a defect. */
  limited: number;
  /** Counts of the non-2xx statuses (`0` is no answer), for the report. */
  failures: Record<string, number>;
  p50: number;
  p95: number;
  p99: number;
  max: number;
};

const round1 = (value: number) => Math.round(value * 10) / 10;

export function summarize(
  operation: string,
  samples: readonly Sample[]
): OperationSummary {
  const mine = samples.filter((sample) => sample.operation === operation);
  const timings = mine.map((sample) => sample.ms).sort((a, b) => a - b);
  const ok = mine.filter(
    (sample) => sample.status >= 200 && sample.status < 300
  ).length;
  const noAnswer = mine.filter((sample) => sample.status === 0).length;
  const limited = mine.filter((sample) => sample.status === 429).length;

  const failures: Record<string, number> = {};

  for (const sample of mine) {
    if (sample.status < 200 || sample.status >= 300) {
      failures[String(sample.status)] =
        (failures[String(sample.status)] ?? 0) + 1;
    }
  }

  return {
    operation,
    count: mine.length,
    failures,
    ok,
    failed: mine.length - ok,
    noAnswer,
    limited,
    p50: round1(percentile(timings, 50)),
    p95: round1(percentile(timings, 95)),
    p99: round1(percentile(timings, 99)),
    max: round1(timings.at(-1) ?? 0)
  };
}

export type StageResult = {
  stage: StageSpec;
  /** How many arrivals were scheduled, and how many answered within the stage's drain time. */
  scheduled: number;
  summaries: OperationSummary[];
  /** All operations of the stage together. */
  overall: OperationSummary;
  /** Seconds from the first arrival to the last answer. */
  elapsedSeconds: number;
};

export function summarizeStage(
  stage: StageSpec,
  scheduled: number,
  samples: readonly Sample[],
  elapsedSeconds: number
): StageResult {
  const operations = [
    ...new Set(samples.map((sample) => sample.operation))
  ].sort();
  const all: Sample[] = samples.map((sample) => ({
    ...sample,
    operation: "all"
  }));

  return {
    stage,
    scheduled,
    summaries: operations.map((operation) => summarize(operation, samples)),
    overall: summarize("all", all),
    elapsedSeconds: round1(elapsedSeconds)
  };
}

/**
 * Picks an index by weight. `unit` is a number in [0, 1), passed in so the caller owns
 * the randomness (and a test can fix it).
 */
export function pickWeighted(weights: readonly number[], unit: number): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = unit * total;

  for (const [index, weight] of weights.entries()) {
    cursor -= weight;

    if (cursor < 0) {
      return index;
    }
  }

  return weights.length - 1;
}

/**
 * How many of the copied orders each institution gets. Half go to the first one: the
 * reads are slowest where the most orders are, so there is where they are timed.
 */
export function splitHistory(total: number, institutions: number): number[] {
  const others = institutions - 1;
  const spread = others === 0 ? 0 : Math.floor(total / 2);

  return Array.from({ length: institutions }, (_, index) =>
    index === 0
      ? total - spread
      : Math.floor(spread / others) + (index <= spread % others ? 1 : 0)
  );
}

export type OneByOneRow = { reader: string; summary: OperationSummary };

/** The reads of the busiest institution, each timed on its own while nothing else runs. */
export function renderOneByOne(
  rows: readonly OneByOneRow[],
  times: number
): string {
  const named = (chosen: readonly OneByOneRow[]) =>
    chosen.map((row) => `${row.reader} ${row.summary.operation}`).join(", ");
  const slow = rows.filter((row) => row.summary.p95 > NFR_01_P95_MS);
  const refused = rows.filter((row) => row.summary.failed > 0);
  const lines = [
    `### Each read of the busiest institution, one request at a time (${times} times)`,
    "",
    "| Reader | Read | p50 ms | p95 ms | Max ms | Failed |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      ({ reader, summary }) =>
        `| ${reader} | ${summary.operation} | ${summary.p50} | ${summary.p95} | ${summary.max} | ${summary.failed} |`
    ),
    "",
    slow.length === 0
      ? `None of the ${rows.length} reads has a p95 above ${NFR_01_P95_MS} ms (NFR-01, OD-12) in this local measurement.`
      : `${slow.length} of the ${rows.length} reads ${slow.length === 1 ? "has" : "have"} a p95 above ${NFR_01_P95_MS} ms: ${named(slow)}.`,
    ...(refused.length > 0
      ? [`Not every request answered 2xx: ${named(refused)}.`]
      : []),
    ""
  ];

  return lines.join("\n");
}

export type LoadReport = {
  startedAt: string;
  build: string;
  machine: string;
  baseUrl: string;
  activeUsers: number;
  data: Record<string, number>;
  stages: StageResult[];
  warmupSeconds: number;
};

const cell = (value: string | number) => String(value);

/** The Markdown block of a run, printed by the CLI; the Indonesian report in `docs/ssk/` is written from it. */
export function renderReport(report: LoadReport): string {
  const lines: string[] = [];

  lines.push(`Measured at ${report.startedAt}.`);
  lines.push("");
  lines.push(
    "This is a LOCAL measurement of one build on one machine, not the capacity of staging or production."
  );
  lines.push("");
  lines.push(`- Build and machine: ${report.build}; ${report.machine}.`);
  lines.push(`- Address: ${report.baseUrl} (loopback only).`);
  lines.push(`- Active users created: ${report.activeUsers}.`);
  lines.push(
    `- Synthetic data: ${Object.entries(report.data)
      .map(([name, count]) => `${name} ${count}`)
      .join(", ")}.`
  );
  lines.push(`- Warm-up: ${report.warmupSeconds} s, not counted.`);
  lines.push("");

  for (const result of report.stages) {
    const { stage, overall } = result;

    lines.push(
      `### Stage \`${stage.name}\`: ${stage.rate} requests per second for ${stage.seconds} s`
    );
    lines.push("");
    lines.push(
      `Scheduled ${result.scheduled}, answered ${overall.count}, finished in ${result.elapsedSeconds} s.`
    );
    lines.push("");
    lines.push(
      "| Operation | Count | OK | Failed | 429 | p50 ms | p95 ms | p99 ms | Max ms |"
    );
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");

    for (const summary of [...result.summaries, result.overall]) {
      lines.push(
        `| ${summary.operation} | ${[
          summary.count,
          summary.ok,
          summary.failed,
          summary.limited,
          summary.p50,
          summary.p95,
          summary.p99,
          summary.max
        ]
          .map(cell)
          .join(" | ")} |`
      );
    }

    lines.push("");

    for (const summary of result.summaries) {
      const statuses = Object.entries(summary.failures);

      if (statuses.length > 0) {
        lines.push(
          `Failures of ${summary.operation}: ${statuses.map(([status, count]) => `status ${status} x${count}`).join(", ")}.`
        );
      }
    }

    lines.push("");
    lines.push(nfr01Statement(result));
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * The statement the report makes about NFR-01 for one stage: the measured p95 beside
 * the number the owner decided, never a pass or fail on a stage that is not the
 * agreed load. The stress stage has no target and says so.
 */
export function nfr01Statement(result: StageResult): string {
  const p95 = result.overall.p95;

  if (result.overall.failed > 0) {
    return `Measured p95 ${p95} ms is NOT comparable with the target: ${result.overall.failed} of ${result.overall.count} requests did not answer 2xx (${UNDECIDED} for any tolerated error rate).`;
  }

  if (result.stage.name === "stress") {
    return `Measured p95 ${p95} ms; this stage looks for the limit and its target is ${UNDECIDED}.`;
  }

  return `Measured p95 ${p95} ms; the NFR-01 target is ${NFR_01_P95_MS} ms at ${NFR_01_ACTIVE_USERS} active users (OD-12), ${
    p95 <= NFR_01_P95_MS ? "below" : "above"
  } the target in this local measurement.`;
}
