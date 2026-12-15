🇬🇧 English (source) · 🇮🇩 [Bahasa Indonesia](GOVERNANCE.id.md)

# Governance

## The principle that binds every decision

**This application issues official letters and records who approved public spending.** A defect here can put two people's names on the wrong trip, give two letters one number, or let someone approve their own travel. Every decision is judged against that.

What follows from it:

- A new rule brings its own checker where one is possible. A rule that is merely written is a rule that erodes, and the most dangerous version is one that looks guarded and is not.
- Official rules are cited, not guessed. A letter layout, number pattern, approver or retention period that cannot be traced to a regulation or a recorded decision is an open decision ([`docs/ssk/keputusan-terbuka.md`](docs/ssk/keputusan-terbuka.md)).
- A gate is loosened only by a deliberate, recorded decision — never quietly, to make CI green.

## Roles

| Role | Authority |
| --- | --- |
| **Owner** (`ahliweb`) | Approves merges and releases, decides Gates 9 and 15, settles open decisions or takes them to the health office |
| **Contributor** | Proposes a change to this repo's code or documentation, with its reasoning and (where possible) its checker |
| **Translator** | Fills in and edits the Indonesian mirrors of the governance documents |
| **AI agent** | May do anything [`AGENTS.md`](AGENTS.md) permits. Never approves, signs or merges |

Roles inside `apps/cms` for its own general-purpose capabilities — module admission, RBAC/ABAC policy — follow `awcms`'s own governance as carried in `apps/cms/GOVERNANCE.md`; this document governs Satu Sehat Kobar as a repository, not `awcms`'s own internal design authority.

## Recording a decision

A product decision is recorded as an `ADR-SSK-nnnn` in [`docs/ssk/adr/`](docs/ssk/adr/README.md). Its status is Proposed until the owner accepts it. The records in [`docs/adr/`](docs/adr/README.md) are inherited from the template: they explain the platform and are not renumbered here.

A decision that belongs to the health office is first listed in [`docs/ssk/keputusan-terbuka.md`](docs/ssk/keputusan-terbuka.md) and stays there with its outcome, who decided, and when.

A changeset alone is enough for a bug fix, a style change, a new component following an existing contract, or a routine dependency update.

## The decision flow

```mermaid
flowchart TD
  Proposal["Change proposal"] --> Branch["Branch from main"]
  Branch --> Gates["bun test + audit:dokumen/rilis/translation green"]
  Gates --> Review["Maintainer review"]
  Review --> MergeCommit["Merge commit — the only method GitHub offers repo-wide"]
  MergeCommit --> Changeset["Changeset, if public/structural"]
  Changeset --> Due{"Backlog due? (audit:rilis)"}
  Due -->|Yes| Release["bun run release"]
  Due -->|No| Done["Done"]
```

## Changes that may not be made alone

The following always need a recorded maintainer decision, however small the change looks:

- Starting SSK feature code before Gate 9, or releasing before Gate 15.
- Merging a `git subtree pull` PR with anything other than a merge commit — the history that the next sync needs is lost otherwise.
- Loosening a gate to make CI green. If the rule really is wrong, change it deliberately, with its reasoning, and record why in the PR.
- Editing `apps/cms`'s source in a way that a future `git subtree pull` is likely to conflict with or silently overwrite, rather than contributing the change upstream first.

## Releases

A maintainer's authority, run through `bun run release` (see [`tools/rilis.mjs`](tools/rilis.mjs)) once `bun run audit:rilis` shows the waiting `.changesets/` backlog is due. What each changeset's `bump` means and the tag format: [`.changesets/README.md`](.changesets/README.md).
