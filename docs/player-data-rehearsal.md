# Player data migration rehearsal

> This is a historical record of the staging rehearsals and their original release gates. The production cutover subsequently occurred; see [deployment](deployment.md) for the final counts, backup scope and verification. Do not treat the staging databases as production backups.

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

This validates service-level recovery using synthetic identities; it does not prove the real Google callback, user consent, full browser journey, guest recovery, or preservation of a nonzero legacy score through an actual sign-in. Existing automated integration tests use isolated synthetic data. The user later chose to exclude the 54 accounts without email from the new app. The three duplicate-email pairs were subsequently rehearsed with the user-approved higher-total policy; see below.

## Historical gates before cutover

1. Apply the approved higher-total policy for duplicate-email pairs and exclude records without email; verify the policy against a fresh source snapshot before cutover.
2. Exercise the real Google sign-in and full game journey using a suitable staged test identity, with specific authorization before using any personal account data.
3. Verify backup and restore requirements for the email-linked accounts and relevant deployment/auth data. The user said new backups of email-less players are not needed; the previously created full users backup remains in place. Arrange secure, durable storage for the backup needed for cutover.
4. Pause legacy writes, take a fresh source-consistent backup or snapshot, restore to the intended destination, verify counts and document-level integrity, and check identity recovery. Prevent simultaneous writes by both backends.
5. Configure a database-scoped credential, public Google consent settings and final domain, rerun release checks, then switch traffic with the documented rollback plan.

## Duplicate-email merge rehearsal

At the user's request, the three duplicate-email pairs were merged **only in the existing isolated staging database**. For each pair, the record with the larger stored total was retained as the primary player (ObjectId tie-breaker), both stored totals were added, and the secondary record was marked `retiredInto` the primary. The complete original documents were stored in the staging-only `migrationMergeArchive` collection and independently checked against the protected backup. No source record was changed.

The initial staged combined totals were 1,038, 3, and 1,423 points; the later approved adjustment below supersedes them. Two pairs had overlapping history dates: one pair had 11 overlapping dates with different records (10 with different daily scores), and another had one differing overlap. The primary player's history was retained on overlap; non-overlapping entries from the secondary were added. All overlapping original entries remain in the archived original documents. **Adding stored totals can double-count overlapping days**; this reflects the user's requested sum and must be explicitly reviewed before live migration.

Each merge and its archive write ran in a staging MongoDB transaction. One pair initially needed no change to the primary document, so its first transaction rolled back; the rehearsal was corrected to verify the matched primary and resumed. Independent final verification confirmed all three primary records, six original archived documents matching the backup, summed totals, secondary retirements, and recovery of all three merged players with synthetic verified identities. The staging copy is now modified with merged records and synthetic authentication mappings; do not use it as a fresh production snapshot.

This is a rehearsal, not a production migration. The old NestJS backend does not honor the new `retiredInto` marker, so applying this exact procedure to its live database while it still serves traffic could yield inconsistent accounts. Complete conflict review and perform a fresh backup and coordinated cutover before any production merge.

## Overlap and score provenance analysis

The following uses the original protected backup, not the staged synthetic scores. “Primary” is the higher-scoring record selected in the rehearsal; dates are shown exactly as stored. The six accounts are anonymized as three pairs.

| Pair | Stored totals, primary + secondary | History sums, primary + secondary | Overlapping stored dates | Sum of secondary history on overlaps |
| --- | --- | --- | --- | --- |
| 1 | 1,027 + 11 | 761 + 12 | 11 of 11 secondary dates | 12 |
| 2 | 3 + 0 | 1 + 0 | 0 | 0 |
| 3 | 1,423 + 0 | 332 + 106 | 1 | 5 |

Pair 1 has these overlaps, written as primary/secondary daily scores: `20/4/2025` 6/1; `21/4/2025` 8/1; `22/4/2025` 5/1; `23/4/2025` 5/1; `26/4/2025` 4/1; `28/4/2025` 5/1; `29/4/2025` 4/1; `3/5/2025` 4/1; `11/5/2025` 6/2; `13/5/2025` 7/1; `14/5/2025` 1/1. All secondary history dates also occur in the primary history, but the stored secondary total is 11 while its history sums to 12. Adding 11 to the primary total risks counting points from already-represented dates again; the records cannot establish exactly how much, if any, was already included in 1,027.

Pair 2 has no overlapping dates and a zero-point secondary total; adding stored totals changes nothing. Pair 3 has an overlap on `20/4/2025` at 5/5 points. Its secondary stored total is zero, so summing the stored totals adds no points, even though its secondary history includes 101 points on 21 dates not present in the primary history. The records do not establish whether those points are already reflected in the primary total.

The historical frontend sent a client-derived accumulated total plus the last daily score to the legacy API; the backend replaced the stored total with that value and separately merged history by date. Consequently, a stored total is not guaranteed to equal the sum of saved history, and the historical records do not establish a unique mathematically correct merged total. A conservative review proposal is to retain the higher stored total for each pair (1,027, 3, and 1,423) and retain both originals in the archive, rather than automatically add the lower record's stored total. The user subsequently approved the higher-total policy for staging. It could omit legitimate points, particularly where histories are incomplete or unique; if practical, obtain affected players' confirmation before production cutover.

## Approved higher-total staging update

Following the overlap analysis, the user approved keeping the higher original stored total for each pair in the staging merges while preserving original histories. The three staged totals are now **1,027, 3, and 1,423**. Only the first pair's primary score changed, from 1,038 to 1,027; the other two totals were already equal to their higher original total.

One staging-only transaction checked all three archive pairs and each original against the protected backup before updating the totals. Post-update checks verified all three primary IDs/totals, retained secondary markers, and service-level player recovery with synthetic identities. All six archived original documents were unchanged and matched the backup; all three displayed merged histories were independently checked against the prior merge policy. Production was not written.

This confirms the chosen policy in rehearsal, not the historically exact total for every player. The staged database still contains synthetic authentication mappings and previous synthetic score tests and must not be used as an untouched production snapshot. A fresh backup, conflict review, and coordinated cutover remain necessary.

## Approved email-only migration rehearsal

The user decided to exclude all 54 players without email from the new app and said no backup for those players is needed. This does not delete the existing source records or the previously created backup, which already includes them; no additional backup of those records was created. The eventual migration should filter a fresh, consistent snapshot and recheck counts and changes rather than assume the earlier backup is current.

## DynamoDB staging rehearsal

The earlier approved email-only rehearsal was checked again against its protected source backup before the DynamoDB copy. All 12 staged profiles matched the reviewed totals and displayed histories, and all six archived originals for the three duplicate pairs matched the backup. A private manifest records the reviewed source digest and hashes of the approved pairs; the importer refuses a changed source or unreviewed pair.

The DynamoDB staging import in `sa-east-1` used that existing snapshot, not a fresh production read. It excluded all 54 email-less records and produced 12 profiles from 15 email-linked originals, applying the higher-total policy to the three approved pairs. It wrote 1,668 player-table items, including history and day-protection markers, and 30 archive-table items containing all 15 email-linked originals. No guest original was archived. The importer verified every planned item; a separate read-only check reconstructed and compared all 15 original archives and independently checked all 12 profiles, their histories, and email mappings. The staging auth table was still empty. No production table, source record, or live traffic was changed.

The owner subsequently tested real Google sign-in against the protected staging deployment. Their existing player was recovered with the same original ID, score and complete displayed history; an independent read-only comparison against the reviewed snapshot confirmed all three. Reload, logout and a second Google sign-in returned to the same profile. This added a real authentication binding and sessions to staging, so the staging importer will intentionally refuse to rerun over it. No production data was changed.

This rehearsal is not a production cutover or a current snapshot. Before public launch, pause legacy writes, obtain and verify a fresh consistent snapshot, review any changed or new duplicates, prepare a separately protected backup and production import, and validate real identity recovery. Do not promote the staging tables directly or assume the old counts are unchanged.

The DynamoDB migration branch includes a pure preparation helper with synthetic tests. It excludes email-less records, keeps the higher total for an explicitly approved pair, chooses the lower ID on a tie, retains both original source records for archiving, and refuses unapproved duplicate groups. Displayed-history overlap follows the prior rehearsal's rule: compare `isoDate` when present, otherwise the original date string, and retain the primary entry on overlap. The helper does not read, archive, or write production data. Before actual use, recheck the fresh snapshot and approved pairs and build protected durable archives, destination writes, verification and resume support; an ID allowlist alone does not detect changed scores or history.

An experimental archive helper can split a serialized original into 240 KiB binary chunks and verify its byte length and SHA-256 digest after reassembly. This avoids putting an arbitrarily large original into one DynamoDB item; tests cover large multibyte documents, missing chunks, reordered chunks, and corruption. It does not itself serialize BSON, store or encrypt data, control access, or provide an independent backup.

A new, separate Atlas staging database was built from the existing backup with **only the 15 email-linked documents**. The three duplicate pairs were merged using the approved higher-original-total rule, retaining original ObjectIds and both email-linked originals in a staging archive. This yielded **12 active accounts**, three retired duplicate records, and **zero email-less records** in that database. All 12 resolved with synthetic verified identities. An independent read-only check verified every active player's retained original total and the approved history policy. All six archived email-linked originals were verified against the backup.

Synthetic authentication IDs were added during this rehearsal; this database is not suitable for direct production use. No production data was written, deleted, or migrated into the live Vercel app. Early attempts to create a new staging database exceeded Atlas's 38-byte database-name limit; they failed before copying records. A shorter name succeeded. Real Google recovery against the email-only staging data, durable rollback arrangements, and coordinated cutover remain pending.
