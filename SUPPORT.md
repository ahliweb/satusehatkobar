🇬🇧 English (source) · 🇮🇩 [Bahasa Indonesia](SUPPORT.id.md)

# Support

## What this channel is NOT

**This repository holds the code and documents of Satu Sehat Kobar. It is not a help desk for health office staff or for the public.** Nothing is deployed yet; see [`docs/ssk/status.md`](docs/ssk/status.md). Never post a letter, an employee's data or a patient's data in an issue: this repository is public.

Questions about the code, the specification, or the integration with `apps/cms` are welcome through GitHub Issues.

## What can be helped with here

| Need | Route |
| --- | --- |
| A broken gate, a wrong CI result, a workspace that does not build | Open an issue with the **Laporan bug** form |
| A question about this repo's structure, its gates, or the subtree embed of `apps/cms` | Open an issue; start from [`AGENTS.md`](AGENTS.md) |
| A question about what SSK will do, or a rule it gets wrong | Read [`docs/ssk/`](docs/ssk/README.md) first, then open an issue naming the REQ or OD number |
| Wanting to help translate a governance document's Indonesian mirror | Open an issue, then see [`CONTRIBUTING.md`](CONTRIBUTING.md#translation) |
| Finding a security vulnerability | **Do not open a public issue.** Follow [`SECURITY.md`](SECURITY.md) |
| Help with a Surat Tugas or an account | Not here. The health office names that channel before the pilot |

## Priority

Handled before anything else: a defect that does not fail any gate but is wrong anyway — a business rule that the specification states wrongly, a workspace boundary quietly crossed, a document that no longer matches what the code does. Every gate in this repo is written to narrow that gap, but a gate only catches what it was written to catch.
