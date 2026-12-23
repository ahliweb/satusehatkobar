---
bump: patch
type: fix
impact: internal
---

# Local CI no longer loses a stop signal that arrives as a step starts

A step of local CI with a time limit runs in a process group of its own, and the tool passes a stop signal (Ctrl-C, SIGTERM) on to that group. The part that passes it on was installed after the step had started. On a busy host the tool can lose the CPU in between, and a signal that arrived then ended the tool and left the step running.

- The part that passes signals on is now installed before the step starts.
- Found when `local-ci/check-toko` failed at the merge commit of v0.2.0 on one of 2,452 tests, the one for this behaviour. In a repeat of its scenario on the same host, 5 of 8 steps were left running before the change and none after it.
- The test read the process id as soon as its file existed, which could be before the id was written. It now waits for the whole line.
- The tests of the deploy scripts have 60 seconds each instead of five. Each one runs a script that starts dozens of short processes, and with a load of about 30 on four processors two of them took just over five seconds.
- Both files come from the template, which carries the same order and the same limit.
