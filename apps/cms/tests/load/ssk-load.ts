/**
 * Implementation of `bun run ssk:load` (entry: `scripts/ssk-load-test.ts`), the load
 * test of Satu Sehat Kobar (issue S1/23, NFR-01 and OD-12). It lives under
 * `tests/load/` for the same reason `tests/bench/` does: it seeds a database through
 * a superuser connection exactly as the e2e fixtures do, and the table-write
 * ownership gate scans `scripts/*.ts` for production writes.
 *
 * ## What it does
 *
 * 1. Refuses any base URL or database that is not on this machine. There is no flag
 *    to widen that: staging and production are measured by the owner's operators
 *    from a runbook step (`docs/ssk/runbook-operasi.md`), never by this tool.
 * 2. Creates a disposable tenant through `POST /api/v1/setup/initialize` (or uses
 *    `--tenant-id`), then seeds the SSK world: `--labs` institutions (UPTD
 *    laboratories, default 20), each with a unit head, a final approver, a letter
 *    operator and seven employees, which is 200 active users at the default, the
 *    figure of NFR-01. Every name is synthetic ("Pegawai Contoh ...").
 * 3. Drives the real write path over HTTP for `--orders-per-lab` duty orders per
 *    institution (create, fill, submit, decide, issue), so the read stages meet rows
 *    in every state: waiting for the head, waiting for the final approver, approved,
 *    issued. The latencies of these writes made while the laboratories are seeded in parallel are reported too.
 * 4. With `--history <n>`, copies the issued ones into `n` finished orders of the past
 *    year (`ssk-load-history.ts`), half of them in the first institution.
 * 5. Times each read of that institution on its own, `--each` times (default 20): the
 *    employee, the two officials, the letter office, the administrator, and an auditor
 *    who reads everything.
 * 6. Runs the stages (`--stage name:rate:seconds`, default: peak hour, a burst of ten
 *    times and the ten-times-burst limit of `docs/ssk/system-design.md` section 6).
 *    Arrivals are open-loop at a fixed rate; each arrival picks one of the 200 users
 *    and one read that user's role makes, with the weights below.
 * 7. Prints a Markdown report and, with `--json`, the raw result.
 *
 * ## What the numbers are
 *
 * A local measurement of this build on this host, where the application, PostgreSQL
 * and this generator compete for the same cores. The report says so. It is not the
 * capacity of staging or production, and a target that no one decided is printed as
 * `(ditetapkan pemilik; belum ditetapkan)`, never as a verdict.
 *
 * Usage:
 *   DATABASE_URL=postgres://... bun run ssk:load -- --base-url http://127.0.0.1:4321
 *     [--tenant-id <uuid>] [--labs 20] [--orders-per-lab 15] [--history 4000] [--each 20]
 *     [--stage peak:1.5:60 --stage burst:15:30 ...] [--warmup 10] [--json <file>]
 *     [--note "free text about the host"]
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";

import { growHistory } from "./ssk-load-history";
import {
  DEFAULT_STAGES,
  NFR_01_ACTIVE_USERS,
  assertLoopbackBaseUrl,
  assertLoopbackDatabaseUrl,
  parseStage,
  pickWeighted,
  renderOneByOne,
  renderReport,
  splitHistory,
  summarize,
  summarizeStage,
  type LoadReport,
  type OneByOneRow,
  type Sample,
  type StageSpec
} from "./ssk-load-lib";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "../integration/ssk-version-fixtures";
import { seedSskWorld, type SskActor } from "../e2e/support/e2e-ssk-fixture";

const EMPLOYEE_KEYS = [
  "ssk.units.read",
  "ssk.agendas.read",
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.duty_submissions.create"
] as const;
const OFFICIAL_KEYS = [
  "ssk.units.read",
  "ssk.agendas.read",
  "ssk.duty_orders.read",
  "ssk.duty_costs.read",
  "ssk.duty_decisions.approve",
  "ssk.duty_decisions.reject",
  "ssk.documents.read"
] as const;
const OPERATOR_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.documents.read",
  "ssk.documents.publish",
  "ssk.documents.update",
  "ssk.document_templates.read",
  "ssk.office_holders.read"
] as const;

const AUDITOR_KEYS = [
  "ssk.units.read",
  "ssk.agendas.read",
  "ssk.duty_orders.read",
  "ssk.duty_costs.read",
  "ssk.documents.read"
] as const;
const ADMINISTRATOR_KEYS = [
  "ssk.units.read",
  "ssk.units.manage",
  "ssk.office_holders.read"
] as const;

type Role = "employee" | "official" | "operator" | "auditor" | "administrator";

type User = SskActor & {
  role: Role;
  lab: number;
};

type Lab = {
  index: number;
  unitId: string;
  officeId: string;
  head: User;
  chief: User;
  operator: User;
  employees: User[];
  executors: { employmentId: string }[];
  orders: {
    id: string;
    documentId: string | null;
    /** Index of the employee who wrote it: an employee reads their own orders only. */
    creator: number;
    /** 0 waits for the head, 1 waits for the final approver, 2 is approved. */
    stage: number;
  }[];
  /** One agenda of the unit; only the history has any. */
  agendaId: string | null;
};

type Options = {
  baseUrl: string;
  databaseUrl: string;
  tenantId: string | null;
  labs: number;
  ordersPerLab: number;
  history: number;
  each: number;
  stages: StageSpec[];
  warmupSeconds: number;
  jsonPath: string | null;
  note: string;
};

function parseArgs(argv: string[]): Options {
  const stages: StageSpec[] = [];
  const values = new Map<string, string>();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;

    if (!arg.startsWith("--")) {
      continue;
    }

    const value = argv[i + 1];

    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${arg} needs a value.`);
    }

    i += 1;

    if (arg === "--stage") {
      stages.push(parseStage(value));
    } else {
      values.set(arg, value);
    }
  }

  const number = (name: string, fallback: number, min: number, max: number) => {
    const raw = values.get(name);
    const parsed = raw === undefined ? fallback : Number(raw);

    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
    }

    return parsed;
  };

  const baseUrl = values.get("--base-url") ?? process.env.E2E_BASE_URL ?? "";
  const databaseUrl = process.env.DATABASE_URL ?? "";

  if (!baseUrl) {
    throw new Error(
      "--base-url (or E2E_BASE_URL) is required, for example http://127.0.0.1:4321."
    );
  }

  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL (a superuser URL of a LOCAL database) is required."
    );
  }

  assertLoopbackBaseUrl(baseUrl);
  assertLoopbackDatabaseUrl(databaseUrl);

  return {
    baseUrl: baseUrl.replace(/\/$/, ""),
    databaseUrl,
    tenantId: values.get("--tenant-id") ?? process.env.E2E_TENANT_ID ?? null,
    labs: number("--labs", 20, 1, 100),
    ordersPerLab: number("--orders-per-lab", 15, 1, 500),
    history: number("--history", 0, 0, 100_000),
    each: number("--each", 20, 0, 1000),
    stages: stages.length > 0 ? stages : [...DEFAULT_STAGES],
    warmupSeconds: number("--warmup", 10, 0, 600),
    jsonPath: values.get("--json") ?? null,
    note: values.get("--note") ?? ""
  };
}

// ---- HTTP --------------------------------------------------------------------------

let keySequence = 0;
const runTag = Math.random().toString(36).slice(2, 8);

async function http(
  options: Options,
  tenantId: string,
  user: SskActor,
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
  timeoutMs = 30_000
): Promise<{ status: number; ms: number; json: unknown }> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${user.token}`,
    "x-awcms-tenant-id": tenantId
  };

  if (method !== "GET") {
    keySequence += 1;
    headers["content-type"] = "application/json";
    headers["idempotency-key"] = `load-${runTag}-${keySequence}`;
  }

  const started = performance.now();

  try {
    const response = await fetch(`${options.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await response.text();
    const ms = performance.now() - started;
    let json: unknown = null;

    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    return { status: response.status, ms, json };
  } catch {
    return { status: 0, ms: performance.now() - started, json: null };
  }
}

type Envelope = {
  success?: boolean;
  data?: Record<string, unknown>;
  error?: { code?: string };
};

const dataOf = (json: unknown): Record<string, unknown> =>
  ((json as Envelope | null)?.data ?? {}) as Record<string, unknown>;

// ---- seeding -----------------------------------------------------------------------

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

async function seedWorld(options: Options, tenantId: string) {
  const world = await seedSskWorld(options.databaseUrl, tenantId);
  const sql = world.sql;
  const labs: Lab[] = [];

  async function office(code: string, name: string): Promise<string> {
    const rows = (await sql`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
      VALUES (${tenantId}, ${code}, ${name}, ${world.offices.dinas})
      RETURNING id
    `) as { id: string }[];

    return rows[0]!.id;
  }

  for (let index = 0; index < options.labs; index += 1) {
    const label = `${index + 1}`.padStart(2, "0");
    const officeId = await office(
      `LOAD-${world.run}-${label}`,
      `UPTD Laboratorium Contoh ${label} ${world.run}`
    );
    const unitRows = (await sql`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${tenantId}, ${officeId}, ${officeId}, 'laboratorium_kesehatan', 'dinas',
              ${`LD${label}-${world.run}`}, ${world.admin.tenantUserId})
      RETURNING id
    `) as { id: string }[];
    const unitId = unitRows[0]!.id;
    const make = async (
      kind: string,
      role: Role,
      keys: readonly string[],
      roleCode: string,
      n: number
    ): Promise<User> => {
      const actor = await world.addActor({
        label: `${kind}-${label}-${n}`,
        displayName: `Pegawai Contoh ${kind} ${label}-${n} ${world.run}`,
        roles: [{ roleCode, keys }],
        officeId
      });

      return { ...actor, role, lab: index };
    };
    const head = await make(
      "kepala",
      "official",
      OFFICIAL_KEYS,
      "ssk_pejabat",
      0
    );
    const chief = await make(
      "akhir",
      "official",
      OFFICIAL_KEYS,
      "ssk_pejabat",
      0
    );
    const operator = await make(
      "operator",
      "operator",
      OPERATOR_KEYS,
      "ssk_operator_surat",
      0
    );
    const employees: User[] = [];

    for (let n = 1; n <= 7; n += 1) {
      employees.push(
        await make("pegawai", "employee", EMPLOYEE_KEYS, "ssk_pegawai", n)
      );
    }

    const executors: { employmentId: string }[] = [];

    for (let n = 1; n <= 5; n += 1) {
      const executor = await world.addActor({
        label: `pelaksana-${label}-${n}`,
        displayName: `Pelaksana Contoh ${label}-${n} ${world.run}`,
        roles: [],
        officeId
      });
      const rows = (await sql`
        SELECT id FROM awcms_hr_employments
        WHERE tenant_id = ${tenantId} AND tenant_user_id = ${executor.tenantUserId}
      `) as { id: string }[];

      executors.push({ employmentId: rows[0]!.id });
    }

    await sql`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, effective_to, created_by)
      VALUES
        (${tenantId}, ${unitId}, 'unit_head', ${head.tenantUserId}, 'definitive',
         'SK Contoh 01', '2026-01-01T00:00:00Z', NULL, ${world.admin.tenantUserId}),
        (${tenantId}, ${unitId}, 'final_approver', ${chief.tenantUserId}, 'definitive',
         'SK Contoh 02', '2026-01-01T00:00:00Z', NULL, ${world.admin.tenantUserId})
    `;

    labs.push({
      index,
      unitId,
      officeId,
      head,
      chief,
      operator,
      employees,
      executors,
      orders: [],
      agendaId: null
    });
  }

  // These two are not among the active users of the stages.
  const auditor: User = {
    ...(await world.addActor({
      label: "auditor",
      displayName: `Auditor Contoh ${world.run}`,
      roles: [{ roleCode: "ssk_auditor", keys: AUDITOR_KEYS }],
      officeId: world.offices.dinas
    })),
    role: "auditor",
    lab: 0
  };
  const administrator: User = {
    ...(await world.addActor({
      label: "admin-01",
      displayName: `Admin Contoh 01 ${world.run}`,
      roles: [{ roleCode: "ssk_admin_lembaga", keys: ADMINISTRATOR_KEYS }],
      officeId: labs[0]!.officeId
    })),
    role: "administrator",
    lab: 0
  };

  // One flow for the level of the laboratories and one letter template for the tenant.
  await seedPublishedPolicy(sql, {
    tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    orgLevel: "uptd",
    effectiveFrom: "2026-01-01",
    steps: [
      { roleKey: "unit_head", unitSource: "own_unit", condition: "always" },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });
  await seedPublishedTemplate(sql, {
    tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    effectiveFrom: "2026-01-01",
    blocks: [
      { kind: "letterhead" },
      { kind: "heading", text: "Surat Tugas" },
      { kind: "field", placeholder: "document.number" }
    ]
  });

  return { world, labs, auditor, administrator };
}

/** Writes the duty orders of one laboratory through the real API, in the order a person would. */
async function seedOrders(
  options: Options,
  tenantId: string,
  lab: Lab,
  samples: Sample[]
): Promise<void> {
  const timed = async (
    operation: string,
    user: SskActor,
    method: "GET" | "POST" | "PATCH",
    path: string,
    body?: unknown
  ) => {
    const result = await http(options, tenantId, user, method, path, body);

    samples.push({ operation, status: result.status, ms: result.ms });

    return result;
  };

  for (let n = 0; n < options.ordersPerLab; n += 1) {
    const creator = lab.employees[n % lab.employees.length]!;
    const executor = lab.executors[n % lab.executors.length]!;
    // A person cannot be on two orders on overlapping days (REQ-010): one slot of three
    // days per round of executors keeps every order lawful.
    const startsOn = addDays(
      "2027-01-04",
      3 * Math.floor(n / lab.executors.length)
    );
    const endsOn = addDays(startsOn, 1);
    const created = await timed(
      "seed:create",
      creator,
      "POST",
      "/api/v1/ssk/duty-orders",
      {
        unitId: lab.unitId,
        title: `Pengambilan Contoh Uji ${lab.index + 1}-${n + 1} ${runTag}`
      }
    );

    if (created.status !== 201) {
      throw new Error(
        `seed: create answered ${created.status} for laboratory ${lab.index + 1}.`
      );
    }

    const draft = dataOf(created.json);
    const orderId = String(draft.id);
    const filled = await timed(
      "seed:fill",
      creator,
      "PATCH",
      `/api/v1/ssk/duty-orders/${orderId}`,
      {
        rowVersion: draft.rowVersion,
        taskText: "Melaksanakan pengambilan dan pemeriksaan contoh uji.",
        basisText: "Surat permintaan CONTOH/021",
        startsOn,
        endsOn,
        members: [{ employmentId: executor.employmentId, isLead: true }],
        destinations: [
          {
            placeText: "Laboratorium Contoh Kabupaten",
            regionCode: null,
            arriveOn: startsOn,
            leaveOn: endsOn
          }
        ]
      }
    );

    if (filled.status !== 200) {
      throw new Error(
        `seed: fill answered ${filled.status} for laboratory ${lab.index + 1}.`
      );
    }

    const submitted = await timed(
      "seed:submit",
      creator,
      "POST",
      `/api/v1/ssk/duty-orders/${orderId}/submit`,
      { rowVersion: dataOf(filled.json).rowVersion }
    );

    if (submitted.status !== 200 && submitted.status !== 201) {
      throw new Error(
        `seed: submit answered ${submitted.status} for laboratory ${lab.index + 1}.`
      );
    }

    // A third stays with the head, a third waits for the final approver, a third is approved.
    const stage = n % 3;
    const documentId: string | null = null;

    if (stage >= 1) {
      await decide(lab.head, orderId, timed);
    }

    if (stage === 2) {
      await decide(lab.chief, orderId, timed);
    }

    lab.orders.push({
      id: orderId,
      documentId,
      creator: n % lab.employees.length,
      stage
    });
  }

  // The letter office issues the letters of every second approved order.
  for (const [index, order] of lab.orders.entries()) {
    if (index % 3 !== 2 || index % 2 === 0) {
      continue;
    }

    const read = await timed(
      "seed:read-order",
      lab.operator,
      "GET",
      `/api/v1/ssk/duty-orders/${order.id}`
    );
    const issued = await timed(
      "seed:issue",
      lab.operator,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: "2027-01-05", rowVersion: dataOf(read.json).rowVersion }
    );

    if (issued.status === 201) {
      const documents = dataOf(issued.json).documents as
        { id: string }[] | undefined;

      order.documentId = documents?.[0]?.id ?? null;
    }
  }
}

async function decide(
  official: User,
  orderId: string,
  timed: (
    operation: string,
    user: SskActor,
    method: "GET" | "POST" | "PATCH",
    path: string,
    body?: unknown
  ) => Promise<{ status: number; ms: number; json: unknown }>
): Promise<void> {
  const queue = await timed(
    "seed:queue",
    official,
    "GET",
    "/api/v1/ssk/approval-tasks?limit=50"
  );
  const items = (dataOf(queue.json).items ?? []) as {
    id: string;
    contentSha256: string;
    dutyOrder: { id: string };
  }[];
  const task = items.find((item) => item.dutyOrder.id === orderId);

  if (!task) {
    throw new Error("seed: the step is not in the queue of the official.");
  }

  const decided = await timed(
    "seed:decide",
    official,
    "POST",
    `/api/v1/ssk/approval-tasks/${task.id}/decisions`,
    { decision: "approve", reason: null, contentSha256: task.contentSha256 }
  );

  if (decided.status !== 200) {
    throw new Error(`seed: the decision answered ${decided.status}.`);
  }
}

// ---- the stages --------------------------------------------------------------------

type Read = {
  operation: string;
  /** Its share of the role's traffic; 0 for a read that is only timed on its own. */
  weight: number;
  path: (who: Who) => string | null;
};

type Who = { lab: Lab; user: User; random: () => number };

/**
 * The reads of each role, with the weight of each in that role's traffic. They are the
 * list and detail reads of the screens in S1 (`docs/ssk/ux.md`): the home, the queue and
 * the letters of an official, the lists, the detail and the executor picker of an
 * employee, the letters of the letter office. Weights are a judgement, stated here and in
 * the report, not a measured mix.
 */
const READS: Record<Role, Read[]> = {
  employee: [
    {
      operation: "duty-orders:list",
      weight: 4,
      path: () => "/api/v1/ssk/duty-orders?mine=true&limit=25"
    },
    {
      operation: "duty-orders:search",
      weight: 1,
      path: () => "/api/v1/ssk/duty-orders?mine=true&limit=25&search=Contoh"
    },
    {
      operation: "duty-orders:waiting",
      weight: 1,
      path: () => "/api/v1/ssk/duty-orders?awaitingMe=true&limit=50"
    },
    {
      operation: "staff:search",
      weight: 1,
      path: () => "/api/v1/ssk/staff?search=Contoh&limit=25"
    },
    {
      operation: "duty-orders:get",
      weight: 3,
      path: (who) => orderPath(who, "")
    },
    { operation: "agendas:list", weight: 2, path: () => "/api/v1/ssk/agendas" },
    { operation: "units:list", weight: 1, path: () => "/api/v1/ssk/units" },
    {
      operation: "duty-orders:timeline",
      weight: 1,
      path: (who) => orderPath(who, "/timeline")
    },
    {
      operation: "duty-orders:costs",
      weight: 0,
      path: (who) => orderPath(who, "/costs")
    },
    {
      operation: "agendas:get",
      weight: 0,
      path: ({ lab }) =>
        lab.agendaId ? `/api/v1/ssk/agendas/${lab.agendaId}` : null
    }
  ],
  official: [
    {
      operation: "approval-tasks:list",
      weight: 5,
      path: () => "/api/v1/ssk/approval-tasks?limit=25"
    },
    {
      operation: "duty-orders:list",
      weight: 2,
      path: () => "/api/v1/ssk/duty-orders?limit=25"
    },
    {
      operation: "duty-orders:get",
      weight: 3,
      path: (who) => orderPath(who, "")
    },
    {
      operation: "duty-orders:timeline",
      weight: 2,
      path: (who) => orderPath(who, "/timeline")
    },
    {
      operation: "duty-orders:costs",
      weight: 0,
      path: (who) => orderPath(who, "/costs")
    },
    {
      operation: "agendas:waiting",
      weight: 0,
      path: () => "/api/v1/ssk/agendas?awaitingMe=true&limit=50"
    },
    {
      operation: "duty-orders:search",
      weight: 0,
      path: () => "/api/v1/ssk/duty-orders?limit=25&search=Contoh"
    },
    {
      operation: "duty-orders:documents",
      weight: 0,
      path: (who) => orderPath(who, "/documents")
    },
    {
      operation: "documents:get",
      weight: 0,
      path: (who) => documentPath(who, "")
    },
    {
      operation: "documents:print",
      weight: 0,
      path: (who) => documentPath(who, "/print")
    },
    {
      operation: "document-numbers:list",
      weight: 0,
      path: () => "/api/v1/ssk/document-numbers?limit=25"
    }
  ],
  operator: [
    {
      operation: "document-numbers:list",
      weight: 2,
      path: () => "/api/v1/ssk/document-numbers?limit=25"
    },
    {
      operation: "duty-orders:waiting",
      weight: 2,
      path: () => "/api/v1/ssk/duty-orders?awaitingMe=true&limit=50"
    },
    {
      operation: "duty-orders:documents",
      weight: 4,
      path: (who) => orderPath(who, "/documents")
    },
    {
      operation: "documents:get",
      weight: 3,
      path: (who) => documentPath(who, "")
    },
    {
      operation: "documents:print",
      weight: 0,
      path: (who) => documentPath(who, "/print")
    },
    {
      operation: "duty-orders:get",
      weight: 0,
      path: (who) => orderPath(who, "")
    }
  ],
  auditor: [
    {
      operation: "duty-orders:list",
      weight: 0,
      path: () => "/api/v1/ssk/duty-orders?limit=25"
    },
    {
      operation: "duty-orders:search",
      weight: 0,
      path: () => "/api/v1/ssk/duty-orders?limit=25&search=Contoh"
    },
    {
      operation: "duty-orders:get",
      weight: 0,
      path: (who) => orderPath(who, "")
    },
    {
      operation: "duty-orders:timeline",
      weight: 0,
      path: (who) => orderPath(who, "/timeline")
    },
    { operation: "agendas:list", weight: 0, path: () => "/api/v1/ssk/agendas" }
  ],
  administrator: [
    {
      operation: "staff-positions:search",
      weight: 0,
      path: () => "/api/v1/ssk/staff-positions?search=Contoh&limit=25"
    },
    {
      operation: "staff-positions:missing",
      weight: 0,
      path: () =>
        "/api/v1/ssk/staff-positions?missing=true&search=Contoh&limit=25"
    },
    {
      operation: "office-holders:list",
      weight: 0,
      path: () => "/api/v1/ssk/office-holders?limit=25"
    },
    {
      operation: "accounts:search",
      weight: 0,
      path: () => "/api/v1/ssk/accounts?search=Contoh&limit=25"
    },
    {
      operation: "offices:search",
      weight: 0,
      path: () => "/api/v1/ssk/offices?search=Contoh&limit=25"
    }
  ]
};

/** A letter that this run issued for the institution. */
function documentPath({ lab, random }: Who, suffix: string): string | null {
  const issued = lab.orders.filter((order) => order.documentId);

  return issued.length === 0
    ? null
    : `/api/v1/ssk/documents/${issued[Math.floor(random() * issued.length)]!.documentId}${suffix}`;
}

/**
 * An order the user may lawfully read: an employee reads the orders they wrote, the head
 * reads every order of the unit, the final approver the orders that have reached them, and
 * the letter office the orders of its institution. A read the scope refuses would be a 404
 * that measures the refusal path, not the screen.
 */
function orderPath({ lab, user, random }: Who, suffix: string): string | null {
  const employee = lab.employees.findIndex(
    (candidate) => candidate.tenantUserId === user.tenantUserId
  );
  const readable = lab.orders.filter((order) => {
    if (user.role === "employee") {
      return order.creator === employee;
    }

    if (user.tenantUserId === lab.chief.tenantUserId) {
      return order.stage >= 1;
    }

    return true;
  });

  if (readable.length === 0) {
    return null;
  }

  const order = readable[Math.floor(random() * readable.length)]!;

  return `/api/v1/ssk/duty-orders/${order.id}${suffix}`;
}

/** Times every read of the first institution, where half of the history is. */
async function timeOneByOne(
  options: Options,
  tenantId: string,
  lab: Lab,
  others: { auditor: User; administrator: User }
): Promise<OneByOneRow[]> {
  const readers: [string, User][] = [
    ["employee", lab.employees[0]!],
    ["head", lab.head],
    ["final approver", lab.chief],
    ["letter office", lab.operator],
    ["administrator", others.administrator],
    ["auditor", others.auditor]
  ];
  const rows: OneByOneRow[] = [];

  for (const [reader, user] of readers) {
    for (const { operation, path } of READS[user.role]) {
      const samples: Sample[] = [];

      // The first two requests warm the connection up and are not counted.
      for (let n = -2; n < options.each; n += 1) {
        const target = path({ lab, user, random: Math.random });

        if (target === null) {
          break;
        }

        const { status, ms } = await http(
          options,
          tenantId,
          user,
          "GET",
          target
        );

        if (n >= 0) {
          samples.push({ operation, status, ms });
        }
      }

      if (samples.length > 0) {
        rows.push({ reader, summary: summarize(operation, samples) });
      }
    }
  }

  return rows;
}

async function runStage(
  options: Options,
  tenantId: string,
  users: User[],
  labs: Lab[],
  stage: StageSpec,
  record: boolean
) {
  const samples: Sample[] = [];
  const pending = new Set<Promise<void>>();
  const interval = 1000 / stage.rate;
  const total = Math.max(1, Math.round(stage.rate * stage.seconds));
  const started = performance.now();
  let scheduled = 0;

  for (let arrival = 0; arrival < total; arrival += 1) {
    const due = started + arrival * interval;
    const wait = due - performance.now();

    if (wait > 1) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }

    const user = users[Math.floor(Math.random() * users.length)]!;
    const reads = READS[user.role];
    const read =
      reads[
        pickWeighted(
          reads.map((candidate) => candidate.weight),
          Math.random()
        )
      ]!;
    const path = read.path({ lab: labs[user.lab]!, user, random: Math.random });

    if (path === null) {
      continue;
    }

    scheduled += 1;

    const task = http(options, tenantId, user, "GET", path).then((result) => {
      samples.push({
        operation: read.operation,
        status: result.status,
        ms: result.ms
      });
    });

    pending.add(task);
    void task.finally(() => pending.delete(task));
  }

  await Promise.all(pending);

  const elapsed = (performance.now() - started) / 1000;

  return record ? summarizeStage(stage, scheduled, samples, elapsed) : null;
}

// ---- main --------------------------------------------------------------------------

async function createTenant(options: Options): Promise<string> {
  const response = await fetch(`${options.baseUrl}/api/v1/setup/initialize`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      tenantCode: `load-${runTag}`,
      tenantName: "SSK Load Tenant",
      officeCode: "HQ-LOAD",
      officeName: "Load Head Office",
      ownerDisplayName: "Load Owner",
      ownerLoginIdentifier: `load-owner-${runTag}@example.test`,
      ownerPassword: `${crypto.randomUUID()}-Aa1!`
    }),
    signal: AbortSignal.timeout(60_000)
  });
  const json = (await response.json().catch(() => null)) as Envelope | null;
  const tenantId = json?.data?.tenantId;

  if (typeof tenantId !== "string") {
    throw new Error(
      `setup/initialize answered ${response.status}; pass --tenant-id of an initialized local tenant.`
    );
  }

  return tenantId;
}

function buildLabel(): string {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8"
    }).trim();

    return `commit ${sha}, bun ${Bun.version}`;
  } catch {
    return `bun ${Bun.version}`;
  }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  let options: Options;

  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`ssk:load: ${(error as Error).message}`);

    return 2;
  }

  const tenantId = options.tenantId ?? (await createTenant(options));
  const seedSamples: Sample[] = [];
  const { world, labs, auditor, administrator } = await seedWorld(
    options,
    tenantId
  );

  try {
    await Promise.all(
      labs.map((lab) => seedOrders(options, tenantId, lab, seedSamples))
    );

    if (options.history > 0) {
      const copies = splitHistory(options.history, labs.length);

      await growHistory(
        world.sql,
        labs.map((lab, index) => ({
          unitId: lab.unitId,
          copies: copies[index]!,
          writers: lab.employees.map((employee) => employee.tenantUserId)
        }))
      );

      const [agenda] = (await world.sql`
        SELECT id FROM awcms_ssk_agendas WHERE unit_id = ${labs[0]!.unitId} LIMIT 1
      `) as { id: string }[];

      labs[0]!.agendaId = agenda?.id ?? null;
    }

    const users: User[] = labs.flatMap((lab) => [
      lab.head,
      lab.chief,
      lab.operator,
      ...lab.employees
    ]);
    const orders = labs.reduce((sum, lab) => sum + lab.orders.length, 0);
    const documents = labs.reduce(
      (sum, lab) => sum + lab.orders.filter((order) => order.documentId).length,
      0
    );
    // What the database holds when the stages start: the whole tenant, earlier runs included.
    const counted = (await world.sql`
      SELECT
        (SELECT count(*) FROM awcms_ssk_duty_orders WHERE tenant_id = ${tenantId})::int AS orders,
        (SELECT count(*) FROM awcms_ssk_approval_steps WHERE tenant_id = ${tenantId})::int AS steps,
        (SELECT count(*) FROM awcms_ssk_approval_decisions WHERE tenant_id = ${tenantId})::int AS decisions,
        (SELECT count(*) FROM awcms_ssk_documents WHERE tenant_id = ${tenantId})::int AS documents,
        (SELECT count(*) FROM awcms_audit_events WHERE tenant_id = ${tenantId})::int AS audit
    `) as {
      orders: number;
      steps: number;
      decisions: number;
      documents: number;
      audit: number;
    }[];
    const totals = counted[0]!;

    console.error(
      `ssk:load: seeded ${users.length} users, ${orders} duty orders, ${documents} issued ST in this run; the tenant now holds ${totals.orders} orders, ${totals.documents} documents, ${totals.audit} audit events.`
    );

    if (options.warmupSeconds > 0) {
      await runStage(
        options,
        tenantId,
        users,
        labs,
        { name: "warmup", rate: 5, seconds: options.warmupSeconds },
        false
      );
    }

    const oneByOne =
      options.each > 0
        ? await timeOneByOne(options, tenantId, labs[0]!, {
            auditor,
            administrator
          })
        : [];
    const stages = [];

    for (const stage of options.stages) {
      console.error(
        `ssk:load: stage ${stage.name} ${stage.rate}/s for ${stage.seconds} s`
      );
      const result = await runStage(
        options,
        tenantId,
        users,
        labs,
        stage,
        true
      );

      if (result) {
        stages.push(result);
      }
    }

    const cpu = os.cpus();
    const report: LoadReport = {
      startedAt: new Date().toISOString(),
      build: buildLabel(),
      machine: `${cpu.length} logical CPUs (${cpu[0]?.model ?? "unknown"}), ${Math.round(os.totalmem() / 2 ** 30)} GiB RAM${options.note ? `; ${options.note}` : ""}`,
      baseUrl: options.baseUrl,
      activeUsers: users.length,
      data: {
        laboratories: labs.length,
        "duty orders seeded by this run": orders,
        "issued ST seeded by this run": documents,
        "finished orders copied by this run": options.history,
        "duty orders in the tenant": totals.orders,
        "approval steps in the tenant": totals.steps,
        "decisions in the tenant": totals.decisions,
        "documents in the tenant": totals.documents,
        "audit events in the tenant": totals.audit
      },
      stages,
      warmupSeconds: options.warmupSeconds
    };

    console.log(renderReport(report));

    if (oneByOne.length > 0) {
      console.log(renderOneByOne(oneByOne, options.each));
    }

    console.log(
      "### Seeding writes (the laboratories in parallel, one request at a time within each)\n"
    );
    console.log("| Operation | Count | OK | p50 ms | p95 ms | Max ms |");
    console.log("| --- | --- | --- | --- | --- | --- |");

    for (const operation of [
      ...new Set(seedSamples.map((sample) => sample.operation))
    ].sort()) {
      const summary = summarize(operation, seedSamples);

      console.log(
        `| ${operation} | ${summary.count} | ${summary.ok} | ${summary.p50} | ${summary.p95} | ${summary.max} |`
      );
    }

    if (options.jsonPath) {
      writeFileSync(
        options.jsonPath,
        JSON.stringify(
          { report, oneByOne, seedSamples: seedSamples.length },
          null,
          2
        )
      );
    }

    // The NFR-01 population is the figure the owner decided; say when it was not reached.
    if (users.length < NFR_01_ACTIVE_USERS) {
      console.error(
        `ssk:load: only ${users.length} active users were created; NFR-01 is stated for ${NFR_01_ACTIVE_USERS}.`
      );
    }

    return 0;
  } catch (error) {
    console.error(`ssk:load: ${(error as Error).message}`);

    return 1;
  } finally {
    await world.sql.end();
  }
}
