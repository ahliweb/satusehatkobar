🇬🇧 English (source) · 🇮🇩 [Bahasa Indonesia](ai-quality-adoption.id.md)

# AI output quality (anti-slop) in Satu Sehat Kobar

## Metadata

- Version: `v1.0.0`
- Last updated: `2026-12-21`
- Changeset: `Adopts the owner's rule on AI output quality for interface and public-text work (DL-197) as a repository document.`

## Scope and authority

This document applies the owner's cross-portfolio rule on AI output quality to this repository. It adds no permission and replaces nothing: [`AGENTS.md`](../AGENTS.md), the specification in [`ssk/spec/`](ssk/README.md), the design tokens and the security controls win over it. A model's review of its own work is not an independent approval and does not replace Gate 9, Gate 15 or a human review.

## When it applies

It is required for any change that creates or changes:

- a screen, component or style in `apps/cms` (the admin screens and the mobile layouts of the SSK module) or `apps/storefront`;
- public or user-facing text, including the guest-book pages and every message a user reads;
- the prototype in `design/prototype/` or a visual specification in `docs/ssk/`.

It is marked **N/A with a written reason in the PR** for pure backend work, migrations, data pipelines, infrastructure, headless slices without a screen, and test-only changes. A comment that changes along with such a PR does not trigger it.

## What to check

1. **Direction.** Name the user, the task, the acceptance criteria and the target widths. If no direction is agreed, label the work a design draft and make no shippable claim.
2. **Real states.** Loading, error, empty, permission-denied and success states exist and are reachable. No fake statistics, fake controls, dead ends or placeholder claims. A control that the API refuses is not shown as available, and hiding it still protects nothing.
3. **Accessibility.** Keyboard order and focus, labels, contrast, zoom and reflow, and screen-reader semantics, against WCAG 2.2 AA. Check the mobile width the repository already tests (360 px) and the widths the change touches.
4. **Copy.** Every number, claim and citation is checked against the specification. No invented testimonials, official names, dates or thresholds (the rule in `AGENTS.md` about undecided values applies). Calls to action point to real destinations.
5. **Originality.** Reference designs are measured for spacing, type and behaviour only; no brand, asset or protected expression is copied.
6. **Repository checks.** Run the repository's own lint, tests, build and applicable accessibility and mobile checks. Do not add tooling for this purpose and do not weaken a check.

## Delivery record

A PR that needs this adds a short record to its body: for each applicable item, **PASS**, **FAIL**, **NOT RUN** or **N/A**, with the command or path that is the evidence. **FAIL** or **NOT RUN** on a required item blocks readiness; **N/A** needs a reason. Never write PASS for a check that did not run.

## Sources and licence

Only concepts were adopted; no code, skill or text was imported. The concept source is the MIT-licensed [Anti-Slop](https://github.com/miqdadbadjuber/anti-slop) project. Standards are cited as references only, with no claim of certification or conformity: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/).

## Changelog

### 2026-12-21 - v1.0.0

- First version: adoption of the AI output quality rule for interface and public-text work.
