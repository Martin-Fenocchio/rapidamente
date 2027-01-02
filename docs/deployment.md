# Deployment and configuration

## Current deployment

The live game remains on [GitHub Pages](https://martin-fenocchio.github.io/rapidamente/), calling the original AWS API Gateway/Lambda in São Paulo. The consolidated application uses the new personal Hobby Vercel project `personal-7f10/rapidamente`, Node.js 24, the Next.js preset, and `npm run build`. The previous `personal-385b/rapidamente` project is inaccessible to the current account. No static export is used. The project root is this repository.

Preview uses the separate MongoDB database `test_nextjs_preview`. It began empty; only synthetic verification players are written there. Source player records were subsequently read and copied to a different, isolated rehearsal database with explicit approval; source records were not modified. Server code requires an explicit database name and never falls back to the URI's default database. MongoDB must support transactions (a replica set).

The MongoDB credential, Google client, and a newly generated Better Auth signing secret were added to the new project’s **Production** environment following explicit approval; this environment is configured to use the separate test database. The existing credential may retain access to the source database: obtain a database-scoped preview credential before sharing staging broadly. Secrets are not included in source, docs, browser bundles, or CLI arguments. `.env*`, `.vercel`, and `.migration-private` are ignored; `.vercelignore` also excludes them from uploads (except the empty `.env.example`).

## Variables

| Variable | Scope | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Server | MongoDB connection credential |
| `MONGODB_DB` | Server | Mandatory explicit application database |
| `BETTER_AUTH_SECRET` | Server | Random signing secret, at least 32 characters |
| `BETTER_AUTH_URL` | Server | Canonical app URL; localhost for development |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Server | Optional Google OAuth client; both required to enable sign-in |
| `NEXT_PUBLIC_BASE_PATH` | Build/public | Empty for the Vercel root deployment |
| `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_SENTRY_DSN` | Build/public | Optional observability |
| `SENTRY_AUTH_TOKEN` | Build | Optional source-map upload |

For previews without `BETTER_AUTH_URL`, auth derives its URL from `VERCEL_BRANCH_URL` or `VERCEL_URL`. Those exact platform-provided origins are also trusted for mutations; unrelated origins are denied. Set a stable explicit canonical URL before configuring Google OAuth. Public variables and the base path require a rebuild when changed. Production and Preview secrets are separate Vercel configurations.

For development, copy `.env.example` to `.env.local` and supply an isolated replica-set database and random secret. Automated tests supply their own local databases and never read private preview credentials.

## Preview releases

```sh
vercel link --scope personal-7f10 --project rapidamente
vercel deploy --scope personal-7f10 --target=preview --yes
vercel curl /api/config --deployment <preview-url> --scope personal-7f10
```

The new project's first deployment was explicitly approved for Production because Vercel requires this for a new project. It runs at `https://rapidamente.vercel.app`, uses `test_nextjs_preview`, and has Vercel Authentication configured for all deployments. An unauthenticated request redirects to Vercel sign-in. Earlier, standard protection left the Production URL publicly reachable; the protection was strengthened after checking. `vercel curl` created an automation bypass secret on the project; manage or revoke it in Deployment Protection settings when no longer needed. Preview deployments require their own Preview environment variables before they can use the database or authentication.

GitHub automatic deployment is pending: the Vercel GitHub integration could not link this repository because it needs repository admin/write access. Grant the Vercel GitHub app access to `Martin-Fenocchio/rapidamente`, then connect this existing personal project. Until then releases use the CLI. GitHub Actions independently runs all checks; configure its `checks` job as required for merges when repository permissions allow.

A protected DynamoDB preview is available at [the migration branch URL](https://rapidamente-git-codex-nextjs-migration-personal-7f10.vercel.app). It was deployed through the Vercel connection from the migration branch and successfully read the 12 rehearsed staging profiles using the scoped AWS role. Its Google callback is registered, and a real sign-in recovered the owner's existing profile, original score and history; reload, logout and repeat sign-in also passed. The preview was temporarily made public for this test at the owner's request, then Vercel Authentication was restored and an unauthenticated request verified the redirect. Since the project is not Git-linked, its DynamoDB preview variables currently apply to all project previews; keep access restricted and isolate or scope those variables before enabling untrusted preview deployments. See `dynamodb-setup.md`.

## Google OAuth and returning players

Google sign-in was verified locally and on the new Vercel production environment with a real test account. The registered stable callback is `https://rapidamente.vercel.app/api/auth/callback/google`; the app remains in Google Testing mode. Sign-in, session reload, logout, and same-player return passed, including a repeat login through the strengthened Vercel Authentication protection. Validate guest account linking in staging before release.

A verified Google email can recover a unique legacy player while preserving the player ID, points, and serialized history. Duplicate emails or an already-linked identity fail explicitly. Existing Firebase sessions and localStorage IDs do not authorize new API writes. Guest identities on the old GitHub Pages origin cannot transfer automatically to a new origin; agree on a recovery flow before cutover.

## Cutover and rollback

1. The user approved and completed an owner-only source player backup and a separate staging rehearsal; see `player-data-rehearsal.md`. Validate durable backup/restore and take a fresh, source-consistent backup for cutover. The deployed test app contains no copied production players.
2. Verify Google OAuth and returning email-linked accounts, canonical timezone/daily limits, and monitoring. The user chose to exclude existing players without email; new guest play is a separate product flow. Review intentional API/auth changes in `api.md` and `authentication.md`.
3. Pause legacy score writes during the transition, take a final backup, and validate the final snapshot. Avoid simultaneous writes through incompatible backends.
4. Configure Production variables for the approved database, stable URL, and Google client. Run all CI checks and production-build acceptance journeys before switching the public link/domain.
5. Keep the old AWS deployment available while validating the release. If rollback is needed before new writes, restore the old traffic path. After new writes, pause writes and reconcile the recorded results first: do not blindly restore an older backup or run both writers.
6. Retire AWS only after the agreed verification period and retain backups according to the chosen policy.

The new Vercel project has a protected Production deployment against test data. No production traffic cutover or AWS retirement has been performed; a source player backup and isolated staging copy were completed for rehearsal.

## Production player-data rehearsal — 2026-12-30

The user approved a read-only production player inspection, owner-only local backup, and restoration to a newly isolated staging database. The snapshot contains 69 players; staging recovery and retry checks passed for nine unique-email players, and three duplicate-email groups were rejected. The user chose to exclude the 54 accounts without email; a new isolated email-only rehearsal produced 12 recoverable active accounts after merging duplicate pairs. The backup and later staging test writes are described in [player-data-rehearsal.md](player-data-rehearsal.md). This rehearsal does not authorize or perform live cutover.

## Production cutover maintenance

Set `RAPIDAMENTE_MAINTENANCE=1` for Vercel Production and deploy before opening a pre-cutover production deployment to the public. The proxy serves a maintenance landing page, permits `/privacidad` and static assets, and returns 503 for game and API routes. It only activates for `VERCEL_ENV=production`; it does not freeze the legacy Lambda or database. Verify it from outside Vercel authentication, including a write endpoint, before relying on it. Keep the legacy game available until the coordinated freeze and import. Remove or change the variable and redeploy only after the imported data and launch prerequisites are verified. Once any new production write is accepted, rollback requires reconciling it before the old backend is restored.
API endpoints also reject requests during production maintenance at the server-handler layer, including Better Auth, as a safeguard in addition to proxy routing. This still does not replace verifying that all other writers to the legacy database are stopped.
