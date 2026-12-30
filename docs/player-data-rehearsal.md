# Player data migration rehearsal

## Scope and safety

On 2026-12-30, the user explicitly approved inspecting production player records, creating a protected backup, and copying them to a separate staging database for a migration rehearsal. The source was the legacy MongoDB `users` collection in database `test`. The rehearsal never wrote to that database, never connected the staging copy to the hosted app, and did not change live GitHub Pages/AWS traffic.

The backup includes the complete documents in `users`, including ObjectIds, emails, score totals, serialized history, and other fields. It is not a full database/cluster backup. It was written as canonical MongoDB Extended JSON into the Git-ignored `.migration-private/` directory; directory permissions are `0700` and the backup file is `0600`. This is filesystem access control, not independent encryption or an off-machine backup. Treat both the backup and staging database as sensitive. The private workspace handoff identifies the backup path and staging database. Do not commit or upload the backup.

The backup was parsed and checked against the records read from production. A new, uniquely named staging database was confirmed empty before restoration. The restored staging documents matched the backup by canonical Extended JSON digest and count. A second read of source records matched the saved backup at the time of the check. These reads were not an atomic, point-in-time snapshot and production writes were not paused. This backup is for rehearsal; the final migration needs coordinated write suspension and a fresh verified backup/snapshot.

## Aggregate inventory

- 69 player records; all have ObjectIds, nonempty names, and finite numeric stored totals. None had an existing `authUserId` mapping.
- 15 records have an email; 54 have no email. Three groups contain duplicate case-insensitive emails, affecting six records. Nine email-linked records have unique emails.
- 52 records have missing or empty history. No stored history was malformed; 907 history entries were found, all with a date and numeric daily points. 59 entries have no time value. All dates used slash-formatted strings; legacy date interpretation needs care.
- Six players with nonempty history have totals matching the sum of history; ten differ. Preserve the stored total and original history; do not reconstruct or recalculate totals from history.

Counts describe this backup, not a permanently fixed production state. Individual names, emails, and scores are intentionally omitted.

## Recovery and score rehearsal

A staging-only rehearsal created indexes and used synthetic authentication IDs to exercise the actual player service for all email groups. All nine unique-email records resolved to their original ObjectId, stored total, and history. All three duplicate-email groups returned `ACCOUNT_LINK_CONFLICT`, with no recovery mismatches or unexpected errors.

Each of the nine recovered staging players then saved a synthetic one-point result for the challenge day; retrying with a different score retained the first result and did not increment twice. All nine checks passed. The rehearsal therefore changed those nine records and created synthetic daily results **only in the staging database**. It is no longer an untouched restore; use the protected backup or create a new staging copy for future rehearsals. The live Vercel test deployment continues to use `test_nextjs_preview`, not this database.

This validates service-level recovery using synthetic identities; it does not prove the real Google callback, user consent, full browser journey, guest recovery, or preservation of a nonzero legacy score through an actual sign-in. Existing automated integration tests use isolated synthetic data. The 54 accounts without email need an agreed ownership/recovery process; names and old IDs alone do not prove ownership. The three duplicate-email conflicts require an explicit resolution process before those accounts can recover.

## Before cutover

1. Review and resolve duplicate-email conflicts and define a safe recovery path for email-less players.
2. Exercise the real Google sign-in and full game journey using a suitable staged test identity, with specific authorization before using any personal account data.
3. Verify full backup and restore requirements beyond `users`, including deployment/auth data and recovery procedures. Arrange secure, durable backup storage and retention.
4. Pause legacy writes, take a fresh source-consistent backup or snapshot, restore to the intended destination, verify counts and document-level integrity, and check identity recovery. Prevent simultaneous writes by both backends.
5. Configure a database-scoped credential, public Google consent settings and final domain, rerun release checks, then switch traffic with the documented rollback plan.
