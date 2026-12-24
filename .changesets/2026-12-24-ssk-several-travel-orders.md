---
bump: patch
type: fix
impact: public
---

# The letters of a duty order with a cost and several executors can be issued

In Satu Sehat Kobar a duty order with a cost gets one ST and one travel order (SPD) for each executor. With two executors or more the database took every letter back when the transaction closed, and the letter office was told that the data was not found (issue #299). This has been so since letters can be issued (v0.2.0).

- Migration 9035: the check of the number book at commit compares the highest number of a series with the counter as the transaction leaves it, not as each number left it. A counter that moved without a number is still refused.
- The database tests that roll back now run the rules of the commit after an issue and after a revocation. The browser test against the real server issues, signs and revokes the letters of three executors.
- No permission, route or setting changes.
