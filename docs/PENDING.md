# Pending work

This is the repository's shared follow-up list. It records known gaps and decisions; it is not a claim that work is scheduled or approved. Review it when planning a change, link the relevant issue or pull request, and move completed items into the appropriate operational or decision document. See [deployment](deployment.md) for the current production state and [testing](testing.md) for the existing safety net.

## Operations and releases

- **Reconnect and verify Vercel Git integration.** The project was not Git-linked, and subsequent Git-source deployments returned `git_info_fail`. The live deployment was made from an explicit upload of tracked files. Decide the production branch and validate permissions and a non-production deployment before enabling automatic releases. Do not silently deploy the old `main` branch or expose preview secrets to untrusted code. Verify the canonical-domain redirects after a promotion.
- **Manage the old MongoDB credential and data.** The active deployment's obsolete MongoDB values are inert placeholders, but older deployment snapshots and the frozen Lambda may retain the original credential. Agree on retention and recovery needs, then remove obsolete access and rotate/revoke credentials without breaking required recovery. The original database is not the active production database.
- **Test backups and recovery.** Agree on retention and independently durable, appropriately protected backup storage. Rehearse restoring player, archive and authentication data in isolation; invalidate potentially revived sessions. Document and practice reconciliation of post-cutover writes before any return to the legacy database. Never re-enable the frozen Lambda as a simple rollback.
- **Improve monitoring and spending controls.** Confirm delivery of the existing account-wide AWS budget alerts, choose a Rapidamente-specific threshold if useful, and establish a practical way to notice production errors and failed logins beyond Vercel's available log retention. The post-launch check found no configured log drains.
- **Review data and privacy operations.** Keep the [privacy page](../src/app/privacidad/page.tsx) aligned with actual providers, retention and the support contact. Establish a process for requests about access, correction and deletion, including retained archives and backups. The approved higher-total duplicate policy avoids automatic double-counting but cannot prove every historical score is exact.

## Quality and reliability

- **Expand coverage deliberately.** Add WebKit/Firefox coverage for the intended browser matrix, accessibility checks and more cross-device journeys. Exercise interruption and recovery of long guest links, real-provider error cases and operational recovery using isolated accounts and data. Do not run automated write tests against production.
- **Address the remaining game-rule edge cases.** Define behavior for expired pending scores across midnight, timezone/weekday mismatches, ambiguous legacy dates, calendar and streak edge cases, zero-score formatting, challenge uniqueness and ranking resets before changing them. Add regression tests and update [game rules](game-rules.md) with every intentional rule change.
- **Move answer verification to the server.** Current sessions protect ownership, and results are bounded and idempotent, but the browser still evaluates individual answers and reports the result. A game-engine redesign needs a documented validation and abuse model.
- **Plan ranking scalability.** The DynamoDB leaderboard currently scans the players table, reads history/mapping items, sorts in memory and returns at most 500 entries. Measure actual cost and latency and design a ranking access pattern before increasing traffic or data volume; preserve the desired consistency semantics.
- **Maintain dependencies and CI.** Review current `npm audit` results and supported fixes, migrate from React 18 when the card-flip dependency is replaced or supports React 19, address remaining Sass and hook lint debt, and update deprecated GitHub Actions when compatible. Configure the checks job as a required branch-protection rule when repository permissions allow. Investigate future flaky tests rather than hiding failures with retries.

## Product direction

- Refactor game logic in independently reviewable changes, preserving existing scores and documenting any rule changes.
- Specify and add new games incrementally, with deterministic rule tests, isolated API integration coverage, and desktop/mobile browser journeys.
