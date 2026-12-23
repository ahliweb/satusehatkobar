# Changelog

Every entry below is folded from `.changesets/` by `bun run release`, which also tags the release. The version is `MAJOR.MINOR.PATCH`, tagged `vX.Y.Z`; the next version is the largest `bump` declared among the changesets a release folds (see [`.changesets/README.md`](.changesets/README.md)) — never a level chosen at release time from a list of file names.

## [0.3.0] — 2026-12-24

### Local CI no longer loses a stop signal that arrives as a step starts

A step of local CI with a time limit runs in a process group of its own, and the tool passes a stop signal (Ctrl-C, SIGTERM) on to that group. The part that passes it on was installed after the step had started. On a busy host the tool can lose the CPU in between, and a signal that arrived then ended the tool and left the step running.

- The part that passes signals on is now installed before the step starts.
- Found when `local-ci/check-toko` failed at the merge commit of v0.2.0 on one of 2,452 tests, the one for this behaviour. In a repeat of its scenario on the same host, 5 of 8 steps were left running before the change and none after it.
- The test read the process id as soon as its file existed, which could be before the id was written. It now waits for the whole line.
- The tests of the deploy scripts have 60 seconds each instead of five. Each one runs a script that starts dozens of short processes, and with a load of about 30 on four processors two of them took just over five seconds.
- Both files come from the template, which carries the same order and the same limit.

### Choose the funding source and the account code of a cost line from one shared list

Funding sources and account codes were typed by hand on every cost line, so one source could be written in several ways and its costs could not be added up. The owner decided on 23 December 2026 that every institution uses one list and that the administrator of the health office (dinas) fills it (OD-05, issue #260, REQ-079).

- The new page "Sumber dana dan rekening" (`/admin/ssk-budget-codes`) shows the list to employees, officials, finance staff, auditors and administrators. The administrator of the dinas adds an entry, changes its explanation, and switches it off or on again. The kind and the code of an entry never change and no entry is deleted, because cost lines and letters carry a copy of the code; a code that was added wrongly, also in its letter case, is switched off and added again.
- The cost step of the duty order wizard offers the active entries only. A code that was stored earlier and is no longer on the list stays readable, is marked, and has to be replaced before the order is submitted.
- A submitted duty order and an issued letter keep the code they were written with, whatever happens to the list afterwards.
- The exit export carries the list.
- Before a deployment is used again: migrations 9031 and 9032, two new permissions, and a list that is empty until the dinas fills it. Without an entry nobody can add a cost line. The steps are in `docs/ssk/runbook-operasi.md`, sections 2 and 3.

### The keyboard goes on where an action was, and typed text stays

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

### The forms, buttons and dialogs of the SSK screens follow the design on wide screens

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

### Print the regional logo and the logo of an institution on the letterhead

The letterhead of duty orders and travel orders had no logo, and paper with a preprinted letterhead does not work either, because the application prints its own letterhead over it. The owner decided on 23 December 2026 that the administrators upload the logos (OD-30, issue #251, REQ-080).

- The page "Unit dan pejabat" has a new section, "Logo kop surat". The administrator of the health office (dinas) uploads the regional logo, printed at the left of every letter. The administrator of a health centre, hospital, pharmacy or laboratory uploads the logo of that institution, printed at the right of its own letters. A logo is a PNG or JPEG file of at most 1 MB and 4000 pixels per side.
- A letter carries the logos that are in force when it is issued. Replacing a logo or taking it off does not change a letter that was already issued, and a letter that was issued without a logo stays without one.
- The exit export carries every logo as a picture and writes format version 4. `ssk:export:verify` still checks folders of versions 1 to 3.
- Before a deployment is used again: migration 9033. There is no new permission. No logo comes with the application: the health office provides the official files and the administrators upload them (`docs/ssk/proses-dan-sop.md`, SOP-010).

### Name the executors whose rank is not recorded before a duty order is submitted

A letter prints dots for the rank and the travel class of an employee whose position nobody has recorded, and those dots stay: the details are copied when the duty order is submitted. The creator could not see this coming. The owner decided on 23 December 2026 that such a duty order is not refused and that its creator is warned (OD-28, issue #261).

- The last step of the wizard names these employees above the submit button, says that the letter will print dots, and says who can record the missing details. The button stays enabled.
- An employee who is not a civil servant and has a recorded position without a rank is not named. Neither is one who has left: the submission refuses that duty order.
- The API answers the names in `membersWithoutPosition` of the approval preview. There is no migration and no new permission.

### A network change on the CI host no longer fails the screen tests

`local-ci/e2e-ssk` failed twice on 23 December 2026, on two different tests of the contract-mock suite and with the same picture: the page was there, but its script had not run. Chromium ends running requests when a network interface of the host comes or goes, and other jobs on the CI host create and remove Docker networks.

- In CI, a failed test of that suite is now run once more, as in the two other browser suites.
- The leg's summary counts the tests that passed only on the repeat, and the log names them, so a repeat is never silent.
- The traces of that suite are now kept with the leg's evidence. They hold the network errors of a failed attempt; the two failures above left none.
- A `test.only` left in by mistake now fails the suite. Before, it hid all other tests and the leg stayed green.

### The SSK screens tell the reader what became of every action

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

## [0.2.0] — 2026-12-23

### Document and verify disabling the template modules SSK does not use

Issue #151. The template carries 41 modules; most are not part of SSK (ADR-SSK-0001). This change lists them and records how to switch the unused ones off per tenant, using the platform's own module lifecycle API. No `apps/cms` code changed and nothing was deleted.

- `docs/ssk/modul-tenant.md` classifies every registered module (9 used, 2 dependencies, 7 kept pending an owner decision, 23 disabled), with the disable order, the rollback, and the local results.
- A disabled module answers 403 `MODULE_DISABLED`, not the 404 the issue assumed; that is recorded as an owner decision rather than changed.
- `tests/ssk-modul-tenant.test.mjs` fails when the table drifts from the module registry or the disable order violates a dependency.

### Specify a guest book for every unit, with QR self check-in and an optional point password

The owner asked for a guest book (buku tamu) usable at every level of the health office, with at least the columns of the paper book in use: No., Hari/Tanggal, Waktu Datang, Nama Tamu, Instansi/Asal, Jabatan, Nomor HP/WA, Keperluan/Kegiatan, Pejabat/Pegawai yang Dituju, Waktu Pulang and Tanda Tangan. Guests may also fill it in themselves by scanning a QR code, behind a point password that an admin turns on or off. This is slice T1 as specification, contract and prototype only; no feature code, because the slice waits for Gate 9.

- `docs/ssk/buku-tamu.md` describes the module; the spec gains CAP-15, REQ-064 to REQ-073, four `awcms_ssk_guest*` tables, the roles `petugas_tamu` and `tamu`, 13 permissions, SOD-10 and SOD-11, and screens UI-20 to UI-24.
- The contract gains 18 operations under the tag Buku tamu, a `guestSession` cookie scheme for the QR routes under `/api/v1/ssk/guest/`, and one event that carries identifiers only.
- THR-024 to THR-027, ALG-012 and DPIA-003 cover forged QR entries, the shared password, and the guests' phone numbers and signatures. OD-21 to OD-24 are reserved in `buku-tamu.md`.
- `tools/ssk/lib.ts` now refuses a `tamu` permission shared with another role or used outside `/guest/` routes; `tests/ssk-spec.test.mjs` proves it.
- The prototype gains the daily list, the staff entry, the QR guest page with the on/off password, QR rotation, the recap and an A4 print view, with the UXT-011 and UXT-012 steps in `tools/ssk/check-prototype.mjs`.

### Rebuild Satu Sehat Kobar on the awcms-one template

The earlier AWCMS-Micro tree is retired and the product starts again from its concept, because issuing numbered letters needs row locks, database-enforced scoping and scheduled workers that the old base did not have.

- The AWCMS foundation runs on PostgreSQL 18 with the `landing` public site.
- Slice S1, from agenda to issued letter, is specified in `docs/ssk/`: requirements, threats, data, access, algorithms and an OpenAPI contract with a generated mock.
- The organisation below the health office (community health centres and their village units, the primary-class hospital, the pharmacy unit and the laboratory) is data that the checker validates, with an approval chain per level.
- Slice E1, non-public access for stakeholders from national level down to RW and RT, is specified. It reads a separate summary, never the internal agenda.
- The printed duty letter and travel letter follow the regency's 2025 regulation on official correspondence, with the travel letter signed by its own officer.
- Slice E2, electronic signing through BSrE and registration in SRIKANDI, is specified with contracts and a local simulation. No real service is connected, and the travel letter stays on paper.
- The template's plans, research and design drops for its store, booking and CRM products are removed. Links to them now point at the template's base commit.
- `bun run ssk:spec:check` proves that the specification agrees with itself.
- A clickable prototype is ready for usability tests.
- The rebuild itself holds no SSK feature code. Slice S1 followed under the owner's exception to Gate 9 (ADR-SSK-0014).

### Restore the owner's execution rules for agents

The rebuild replaced `AGENTS.md` with the template's and lost the owner's "Pedoman Eksekusi Wajib" section, the `pelaksana-kritis` agent, and the longer rules of the other two agents.

- The section is back in both language files, word for word, at version v1.15.1 (the lost copy was v1.11.0).
- The three agent definitions match the same version.
- `AGENTS.md` now says that the root knowledge graph does not exist yet, and that an agent changes Git configuration only when the user asks.

### Close GHSA-rfgr-cjwv-66j6 by moving semver to 7.8.6 in the lockfile

`bun audit` started reporting a moderate advisory against `semver` 7.8.5 (ReDoS in range parsing, affected `>=7.0.0 <7.8.6`), which turned `local-ci/security` red on `main`. Every dependent declares a `^7` range, so `bun audit fix` moved the single resolved version to 7.8.6 in `bun.lock` with no `overrides` entry and no `package.json` change. `bun audit` reports no vulnerabilities afterwards and `bun run check:lockfile` is in sync.

### Add a `diputuskan` status to the SSK organization spec

`docs/ssk/spec/organization.yaml` knew only `terverifikasi` (rule text read) and `usulan` (waiting for a decision). Owner decisions OD-02, OD-04, OD-15 and OD-16 are recorded but do not mean the rule text was read, so a third value, `diputuskan`, now exists. The spec gate in `tools/ssk/lib.ts` accepts the three values for unit kinds, signatories and the new per-level `status` of `default_policies`, and rejects anything else. The generated organization catalog shows the status of each approval flow, so a decided flow is no longer headed as a proposal. The pharmacy and laboratory UPTD flows stay `usulan` until #154.

### Add qrcode-generator and jsqr as dev dependencies for the guest book prototype QR

The guest book prototype showed a placeholder box where the QR code goes. It now draws a real, scannable QR code that holds the point's guest address (`https://ssk.contoh.test/tamu/<token>`, a made-up address). `qrcode-generator` 2.0.4 (MIT) is bundled into `design/prototype/index.html` by `bun run ssk:prototype`, so the prototype stays one offline file. `jsqr` 1.4.0 (Apache-2.0) is used only by `tests/ssk-prototype-qr.test.mjs`, which reads the code back and checks it equals the input. Both are pinned exactly in the root `package.json`, `bun.lock` was updated by `bun install`, and there are no `overrides`. `bun audit` reports no vulnerabilities.

### Add the SSK compose override for a Traefik-fronted Docker host

Adds `ops/ssk/traefik.override.yaml`, a small override on top of `compose.production.yaml` that publishes `cms` through an existing Traefik proxy and gives containers, volumes, images and the project a per-environment name so a staging and a production stack can share one host. Adds per-environment example env files (placeholders only), `tests/ssk-deploy-compose.test.mjs`, and the runbook `docs/ssk/penerapan.md`. `compose.production.yaml` is unchanged. Nothing is deployed by this change.

### Use the product domains in the SSK prototype, contract and documents

By the owner's instruction of 17 December 2026, production is `ssk.dinkes.top` and staging is `ssk-staging.dinkes.top`. The guest book QR codes of the prototype now encode `https://ssk.dinkes.top/tamu/<token>` (with example tokens), the OpenAPI contract lists both servers and uses the production address in its examples, and `system-design.md`, `buku-tamu.md` and `status.md` record the addresses and the variables set at installation (`APP_URL`, `AWCMS_BASE_URL`, `TURNSTILE_EXPECTED_HOSTNAME`). `AGENTS.md` still requires `.test` domains in example data, except these two product addresses. Both names have had a DNS record since that day, and only staging is installed. No product code changes.

### Point the SSK stack DSNs at the stack's own database container

The first staging install found that `cms`, which also joins the shared Traefik network, resolved the bare host `postgres` to another service's database there, so every database-backed route answered 404. The example env files now name `<project>-postgres` (`ssk-staging-postgres`, `ssk-prod-postgres`), and `tests/ssk-deploy-compose.test.mjs` pins that. `docs/ssk/penerapan.md` records the other lessons of that install: the init-script permissions under `umask 077`, `docker compose run` reading a script's stdin, and bootstrapping the tenant behind an unreachable host before the public route exists. `docs/ssk/status.md` records that staging is running.

### Close the gaps found in the SSK usability test plan

The prototype check of issue #152 found five gaps in the S1 usability plan, and the owner decided each on 2026-12-17. `docs/ssk/ux.md` and the K/02 moderator material now add an organization admin to the participants, a new task UXT-013 for the finance verifier (UXT-011 and UXT-012 already belong to the guest book), limit UXT-005 to dinas operators, and sharpen the success criterion of UXT-003. The prototype asks for the password again when an admin assigns an official (SOP-002 step 4; `ssk.office_holders.assign` is already `step_up` in the access spec) and carries one sample order, ST-5MWQD, waiting at the finance step with a cost line that does not fit. `tools/ssk/check-prototype.mjs` walks both. No product code changes.

### Add the `local-ci/e2e-ssk` leg

SSK admin e2e specs and the SSK mock Playwright suite ran only on a developer's machine, because no leg ran `*.e2e.ts` under `apps/cms` (issue #207). The new leg runs the mock suite, then starts its own PostgreSQL 18.7 container, migrates, builds and serves `apps/cms`, initialises a tenant and runs every `tests/e2e/admin-ssk-*.e2e.ts` spec. It removes only the container and process it started. Run it with `bun run ci:e2e-ssk`. Whether it becomes a required check is the owner's decision.

### Add the `ssk` module: from agenda to issued letter

Satu Sehat Kobar gains its own additive module in `apps/cms/src/modules/ssk/`, built slice by slice under the owner's exception to Gate 9 (ADR-SSK-0014). Every table forces row-level security with a tenant policy and a restrictive scope policy. The API checks the permission of a request, and the database limits what the request reaches to the scope of that permission.

- Migrations `9000` onward add the `awcms_ssk_*` tables, the `ssk.*` permissions each route enforces, and guard triggers for separation of duties.
- Admin screens for units and office holders, approval policies and document templates (versioned), agendas, duty orders with members, destinations and server-computed costs, the approval queue, and issued letters with their signed scans.
- A submitted duty order is frozen as a round, and officials decide it step by step. An approved one is issued as letters, numbered from one sequence per unit, document type and year. Every number begins with `CONTOH/` until the official pattern is decided (OD-03).
- New `/api/v1/ssk/*` operations, documented in `apps/cms/openapi/modules/ssk.openapi.yaml`.
- An existing tenant must run `bun run identity-access:permissions:backfill` in `apps/cms` after migrating, so its roles receive the new permissions.
- No production deployment happened.
- A local load test (`bun run ssk:load`, loopback only) and a phone e2e spec measure NFR-01 and REQ-037. The admin topbar no longer makes the page 20 px wider than a 360 px screen (the account cluster may now shrink); this edits `apps/cms/src/styles/admin.css`, an upstream file.
- The exit export (`bun run ssk:export -- --tenant-id=<id> --out=<new folder>`, offline check `bun run ssk:export:verify`) writes one CSV per table, one JSON file per frozen snapshot, the clean signed originals byte for byte, a manifest and a checksum list. What it carries and which database role runs it: see "Export costs and full employee numbers under a database role of their own". Restoring into a real empty environment is an operator step.
- Operating signals: `bun run ssk:metrics:check` (a read-only job, every five minutes in the example crontab) reads the oldest open approval step and how many passed their limit, the oldest pending signed scan, the oldest pending domain event delivery, refused reads per user, `MEMBER_CONFLICT` refusals and the number ledger against the letters, as counts and ages only, and ends `partial` with one warning log line per signal past its limit. `ops/ssk-backup-age-check.sh` reports the age of the last good backup. No alert channel or recipient is configured; that is an operator step.
- Operations runbook and first units: `docs/ssk/runbook-operasi.md` (release, migration, permissions, backup and restore, file store, rollback, alert response, incidents, user support, manual emergency numbering, revocation) and `bun run ssk:bootstrap` (an owner-connection operator command that creates a tenant's first dinas, UPTD and puskesmas units and gives the first institution administrator the role `ssk_admin_lembaga`; idempotent, one transaction, dry run by default, audited with codes and counts only). No migration. The official number pattern, the alert channel, the memory limits of the containers and the backup hour remain open, and nothing was run against a server.

### Judge uploaded scans with a ClamAV daemon on our own server

Until now every uploaded signed scan stayed held, because no scanner existed (OD-26). The job `ssk:files:scan` can now ask a ClamAV daemon, and a clean answer signs the document (ADR-SSK-0008). No server runs the daemon yet: installing it is an operator step (`docs/ssk/penerapan.md`, section 13).

- Only the daemon's own clean answer opens a file, and only with signatures younger than the owner's limit. No connection, a time limit, a limit of the daemon or an unknown answer keeps the file held and never served.
- New variables: `SSK_CLAMD_HOST`, `SSK_CLAMD_PORT` and `SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS`. The age limit has no default in code or in compose; the owner decided 7 days on 2026-12-22 (OD-26), and the two example env files carry that value. `bun run config:validate` fails on half a configuration.
- `ops/ssk/clamav.override.yaml` adds two services from one image, pinned by digest and without root: the daemon, on a network without a way out that only the scan job shares with it, and freshclam, which fetches the signatures. Together they are limited to 4 GiB.
- One run now asks about every waiting file, the newest first, instead of the 50 oldest. A file that can never be judged no longer keeps its place in front of the others.
- A file whose object is not in the store is now held instead of rejected. A rejection is final, and the store may only be the wrong one or not filled yet.
- The status line of the job names the reason a file is held, the log names the file, and the runbook explains each reason.

### A transfer or an ending takes effect on its day

The personnel data takes a transfer or the end of an employment before its day. Satu Sehat Kobar used it at once: as soon as a transfer for next month was entered, the employee lost the access to their present unit, and someone who retires next week could not be put on a duty order any more (issue #254).

- The unit of an employee is now the one they work in today (Asia/Jakarta). That holds for the access an account has through its unit or institution, the staff picker, the executors of a duty order, the recorded positions and what a letter prints. Nobody has to do anything on the day itself.
- The rest of what an account reaches does not end with the employment: its own orders and agendas, the approval steps of an office it still holds, and the reading of an auditor. Revoke the role, the office or the account for that (runbook section 6).
- Someone hired for a later day is not offered as an executor before the first day.
- A position that begins on or after the day an employee leaves the unit is refused, and the message names that day. So the administrator of the present institution can learn it, but not whether it is a transfer or an ending. The new institution records its own from then on.
- Migration `9030` replaces two functions and one read policy with the same rule. It changes no table and no row.
- Not checked: whether an executor still works in the unit on the days of the journey. An order for a journey after a recorded transfer or ending is accepted.

### Export costs and full employee numbers under a database role of their own

The owner decided that an exit export carries the costs and the full employee numbers (OD-27, ADR-SSK-0016). Without them a copy cannot show what a trip cost or whom a letter named. The worker role must not gain that reading: it runs every few minutes, an export runs rarely. The export therefore has its own role, and the worker now reads less than before.

- Migration `9027` creates `awcms_ssk_export`, shipped `NOLOGIN`. It reads the exported columns and adds its own audit rows, and nothing else. `awcms_worker` keeps only the columns that the scan job and the metrics job read, so it no longer reads the content of a letter.
- `bun run ssk:export` now needs `--operator-id=<user id>`: an active user of that tenant, recorded in the audit log. It connects through `SSK_EXPORT_DATABASE_URL` only and refuses to start next to a shared login. `bun run config:validate` fails when that variable is part of a deployment's environment.
- The folder has format version 2, with the cost lines and the full numbers in it. `bun run ssk:export:verify` still checks version 1 folders.
- A letter or a round that no longer matches its recorded fingerprint makes the export `partial`. It is still written, so one damaged row does not block an exit.
- A run that is stopped (Ctrl-C, `SIGTERM`) removes its unfinished folder and records the failure. The limit of a run is four hours, not the 15 minutes of an ordinary job.
- `bun run security:readiness` checks the exact rights of the role and warns while it can log in or still has an open session.
- Nothing was run against a server. Opening and closing the role is an operator step (`docs/ssk/penerapan.md`, section 14).

### Print the duty letter and the travel order in the layout of the regulation

A printed duty letter (ST) had no _Dasar_, _Kepada_ and _Untuk_. A travel order (SPD) could not print the transport, the place of departure, the number of days, the account or the number of its duty letter, although the employee had entered them and the officials had approved them. Both letters now follow Lampiran I of the regent's regulation 7/2025 (REQ-049, `docs/ssk/naskah-cetak.md`).

- Two new template blocks, `duty_form` and `travel_form`. In the template screen the button "Pakai susunan baku" fills an empty template with the standard structure; an administrator still checks and saves it, and another one publishes it.
- **A template that is already published keeps its list of blocks, but the blocks print their present form in every new letter.** It has no _Dasar_, _Kepada_ and _Untuk_ and no ten rows until a new version is published. What changes at once is the heading above the initials, the dots for a signer whose rank is not recorded, the place and date of a travel order, and parts I to VIII with a second signature on its back.
- The travel order shows the ten numbered rows, the initials and the signature on the front, and parts I to VIII on the back. More than four destinations are printed as a table.
- The letter office now sees the account that a journey is charged to, or the funding source of a cost line without an account (REQ-034). No amount is printed. Both are free text, so an amount typed into one of them would be. The letter office still cannot read the costs.
- A value without a source is printed as dots to be filled in by hand: the place of issue, _Kode No._, and the rank and cost class of an employee whose position is not recorded. The letterhead has no logo yet (#251).
- Migration `9028` adds the two blocks to the check of the template table and refuses a form on the other letter. It writes no row.
- Letters already issued keep their words; a new print of them uses the new style sheet. A duty letter that was submitted before this release and is issued after it prints dots for the account, and the unit of an employee instead of the institution.
- **Do not go back to an earlier version once a template with one of the new blocks is published.** The earlier version skips a block it does not know: it would number and freeze letters without a body, and leave the body out of a new print. Letters already issued stay intact in the database.

### Keep signed scans in a private bucket

The signed scans can now live in a private bucket behind the S3 API instead of a directory of the server (OD-25, ADR-SSK-0015). The owner chose Cloudflare R2. The bucket and its keys do not exist yet: creating them is a step of the owner (`docs/ssk/penerapan.md`, section 12).

- New variables: `SSK_FILE_STORE_S3_ENDPOINT`, `SSK_FILE_STORE_S3_BUCKET`, `SSK_FILE_STORE_S3_ACCESS_KEY_ID` and `SSK_FILE_STORE_S3_SECRET_ACCESS_KEY`. A part of them, or any of them next to `SSK_FILE_STORE_DIR`, means no store: uploads and downloads answer 503, and `bun run config:validate` fails.
- `ops/ssk/object-store.override.yaml` hands the web application a pair of keys that writes, and the scan and the export a pair that only reads.
- `bun run ssk:file-store:check` proves a bucket before it is used: of two writers of one key exactly one wins, and a missing file is told from a failure. With `--read-only` it proves that a pair cannot write.
- An upload and a download call the store outside the database transaction, so a slow store no longer holds a connection.

### Officials and institution administrators need an enrolled second factor

The owner decided on 2026-12-17 that a second factor is mandatory for officials and institution administrators (OD-11), and on 2026-12-22 how to enforce it: flag the permissions that only those two roles hold. Until now nothing enforced it, so an official could approve a duty order with a password alone.

- An account without an enrolled factor is refused on those permissions with `403 MFA_ENROLMENT_REQUIRED`: the approval queue and decisions, units, office holders, approval flows, templates, agenda confirmation and document revocation. It can still sign in and use what an employee may use. Operators and employees are not asked for a factor.
- Before releasing this, ask every official and institution administrator to enrol an authenticator under My account, and keep `AUTH_MFA_ENABLED=true` with its key on the server (`docs/ssk/penerapan.md`, step 3). `bun run security:readiness` reports how many holders have not enrolled.
- The approval queue says what is missing and links to My account instead of saying "not allowed"; six more screens say that controls are hidden for that reason, to an account that would get those controls by enrolling. When the factor is lost while a screen is open, the refused action or list says so and points to My account.
- The specification carries the rule as REQ-077 with a flag on twenty permissions, and `bun run ssk:spec:check` fails when the flag or an operation's declared refusal drifts from it. Eleven of the twenty have routes today.
- Test fixtures give a seeded account that holds such a permission an enrolled factor.

### Record the rank, the position and the travel class of an employee

A duty letter and a travel order print the rank, the position and the travel class of each employee (REQ-049), but nothing could record them, so every letter carried dots to be filled in by hand. The administrator of an institution now records them in the screen "Unit dan pejabat" (REQ-078, issue #249).

- The list shows the active employees of the administrator's units, each with what is recorded now and what is already recorded for a later day. A filter shows those who have nothing yet.
- An entry begins on a day. A new one ends the earlier one on that day. An entry with the same first day replaces a mistake: the replaced one is voided and kept. Letters already issued do not change.
- After a transfer the position of the former unit is no longer printed. The employee counts as not filled in until the new institution records one, from the day of the transfer at the earliest. The same holds for a row that was loaded into the database earlier for a unit the employee does not work in now.
- The rank of an official who signs the duty letters of another institution, such as an acting head sent by the dinas, is now printed on them. That institution reads the position the signer has today and no other position of the dinas.
- Migration `9029` adds the void columns, the guards and the write policies of `awcms_ssk_staff_positions`. It writes no row. There is no new permission: recording a position belongs to managing units (`ssk.units.manage`), which needs a second factor since REQ-077.
- A duty order whose executor has no recorded position can still be submitted, and its letters print dots. Whether it should be refused is an open decision (OD-28).
- Do not install an earlier version again once a position has been recorded through the screen: it does not know voided entries, reads such an employee twice and can print a voided rank on a new letter (runbook section 16).
- Positions are recorded one at a time. There is no import, and the personnel data of the platform is not changed.
- In every form of Satu Sehat Kobar the links of the error summary now stand far enough apart to be hit one by one (WCAG 2.2, 2.5.8).

### Table titles use the width of a narrow screen

Below 768 px the lists of the Satu Sehat Kobar screens become cards, but the title of the list stayed as narrow as its longest word and folded into up to five lines beside an empty space (REQ-037, issue #253).

- The title now takes the width of the cards, at most two lines at 360 px. Nothing changes on a wide screen.
- The fix is in the table builder of the module (`tableCaption` in `ssk-ui-kit.ts`). The style sheets of the platform are not changed; the booking screens carry a rule of their own for the same effect.

### Require domutils 4.1.0 or later for six advisories

Six advisories for `domutils` 3.2.2, two of them high (GHSA-42h4-gpjh-8xhf and GHSA-67qx-9g9r-35qr), were published after the last full check of this release, and `bun audit` failed on `main` and on every pull request from then on (issue #263). The package comes in through `apps/cms > astro > svgo > css-select`, whose declared range `^3.2.2` does not admit the fix. An `overrides` entry `"domutils": ">=4.1.0"` moves it to 4.1.2.

- The entry is in the root `package.json` and in `apps/cms/package.json`, each with its `bun.lock`, because the production images of `apps/cms` install from the second lockfile. Upstream merged the same entry in ahliweb/awcms#2243; it is taken here before the next sync and recorded in `docs/ssk/penyimpangan-hulu.md`.
- The application never runs the package. Astro loads `svgo` only when its SVG optimiser is configured, which this repository does not do.

## [0.1.0] — 2026-12-15

Dibuat dari template awcms-one v0.23.0 (603835d0dedf722ea86bb0d180a2f86ce68fba67).
