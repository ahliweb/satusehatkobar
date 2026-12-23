---
bump: patch
type: fix
impact: internal
---

# A network change on the CI host no longer fails the screen tests

`local-ci/e2e-ssk` failed twice on 23 December 2026, on two different tests of the contract-mock suite and with the same picture: the page was there, but its script had not run. Chromium ends running requests when a network interface of the host comes or goes, and other jobs on the CI host create and remove Docker networks.

- In CI, a failed test of that suite is now run once more, as in the two other browser suites.
- The leg's summary counts the tests that passed only on the repeat, and the log names them, so a repeat is never silent.
- The traces of that suite are now kept with the leg's evidence. They hold the network errors of a failed attempt; the two failures above left none.
- A `test.only` left in by mistake now fails the suite. Before, it hid all other tests and the leg stayed green.
