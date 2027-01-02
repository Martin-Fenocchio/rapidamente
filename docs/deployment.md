# Deployment and configuration

## Current deployment

The public game runs at [rapidamente.martinfenocchio.com](https://rapidamente.martinfenocchio.com/) on Vercel project `personal-7f10/rapidamente`, using production DynamoDB tables in AWS `sa-east-1`. The GitHub Pages address now redirects to that domain. The `rapidamente.vercel.app` alias also redirects to the canonical domain; verify that redirect after future promotions. The old API Gateway/Lambda is frozen with reserved concurrency zero; do not re-enable it without first reconciling new production writes. The original MongoDB data has been retained as a rollback reference, not as the active application database.

The production project's obsolete MongoDB URI and database-name values were replaced with inert placeholders before the final deployment. Earlier deployments and the frozen legacy Lambda may still retain the original credential; do not revoke it until the recovery plan accounts for those dependencies.

Production uses the `rapidamente-production-players`, `rapidamente-production-auth`, and `rapidamente-production-archive` tables. The Vercel application role cannot access the archive. DynamoDB point-in-time recovery and deletion protection are enabled. Preview remains separately protected and uses staging DynamoDB tables containing rehearsed data and test activity. The Vercel project is not Git-linked; preview environment variables apply to all previews, so restrict deployments to trusted code.

The 2027-01-02 cutover froze the legacy Lambda, took and checked an owner-only email-linked source backup, then imported 15 email-linked originals into 12 profiles. Three duplicate pairs use the approved higher-total rule; all 15 source documents are archived in production. The 54 email-less source records were excluded. Independent reads checked each profile, history, email mapping, and original archive before launch. A subsequent Google login recovered the owner's original player ID, score and history in production. The old source was not modified. Exact source counts are a cutover snapshot, not a current account count.

## Variables

| Variable | Scope | Purpose |
| --- | --- | --- |
| `RAPIDAMENTE_DATABASE_PROVIDER` | Server | Selects `dynamodb` in production and preview |
| `RAPIDAMENTE_DYNAMODB_ENVIRONMENT`, `RAPIDAMENTE_DYNAMODB_REGION` | Server | Fixed table namespace and AWS region |
| `AWS_ROLE_ARN` | Server | Environment-specific Vercel OIDC role |
| `RAPIDAMENTE_MAINTENANCE` | Server | `1` enables production cutover maintenance; deployed value is `0` |
| `MONGODB_URI` | Server | MongoDB connection credential for legacy/local use |
| `MONGODB_DB` | Server | Mandatory explicit application database when using the MongoDB provider |
| `BETTER_AUTH_SECRET` | Server | Random signing secret, at least 32 characters |
| `BETTER_AUTH_URL` | Server | Canonical app URL; localhost for development |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Server | Optional Google OAuth client; both required to enable sign-in |
| `NEXT_PUBLIC_BASE_PATH` | Build/public | Empty for the Vercel root deployment |
| `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_SENTRY_DSN` | Build/public | Optional observability |
| `SENTRY_AUTH_TOKEN` | Build | Optional source-map upload |

For previews without `BETTER_AUTH_URL`, auth derives its URL from `VERCEL_BRANCH_URL` or `VERCEL_URL`. Those exact platform-provided origins are also trusted for mutations; unrelated origins are denied. Set a stable explicit canonical URL before configuring Google OAuth. Public variables and the base path require a rebuild when changed. Production and Preview secrets are separate Vercel configurations.

For development, copy `.env.example` to `.env.local` and supply an isolated replica-set database and random secret. Automated tests supply their own local databases and never read private preview credentials.

## Preview releases

The CLI commands below require an account with access to the intended Vercel project. Confirm the active account and project before linking or deploying; the connected Vercel API can also be used when the CLI is signed into another account.

```sh
vercel link --scope personal-7f10 --project rapidamente
vercel deploy --scope personal-7f10 --target=preview --yes
vercel curl /api/config --deployment <preview-url> --scope personal-7f10
```

The project is not connected to Git. Deployments have been created through Vercel's connected API from a specified Git commit. Vercel Authentication protects preview and generated deployment URLs; production domains are public. The team-scoped OIDC roles restrict each environment to its own tables. The migration branch preview points to staging and must not be treated as pristine or promoted as production data.

## Google OAuth and returning players

The Google Auth Platform project is in production mode. Its production callback is `https://rapidamente.martinfenocchio.com/api/auth/callback/google`, and the public privacy page is `/privacidad`. Production Google sign-in and recovery of an existing profile were verified on 2027-01-02. Staging additionally verified real guest-to-Google linking, including preservation of the prior score and history.

A verified Google email can recover a unique legacy player while preserving the player ID, points, and serialized history. Duplicate emails or an already-linked identity fail explicitly. Existing Firebase sessions and localStorage IDs do not authorize new API writes. The user chose not to migrate old email-less guest profiles; new guest play is supported separately.

## Rollback and operations

The live DynamoDB database has accepted production authentication writes. Do not simply unfreeze the legacy Lambda or redirect players to MongoDB: pause writes and reconcile all newer data first. The retained MongoDB source, owner-only local backup, and production archive are recovery references. Restoring an authentication table can revive sessions; invalidate sessions as part of any restore. Keep the source and backup until a retention and recovery plan is agreed.

The production application matches the code in commit `9fd5b1a`, which passed the full GitHub Actions run. A subsequent test-only commit increased the CI timeout after investigation of a slow mobile run and also passed CI. The final deployment was built from tracked files at `2cd232e` (excluding `docs/`); its application code is identical to `9fd5b1a`. Vercel Git-source deployments returned `git_info_fail`, so the final deployment used an explicit source-file upload. Reconnect and validate Git integration before relying on automatic releases. The 15-minute post-launch Vercel runtime error scan returned no error/fatal entries, and the project has no configured log drains; monitoring beyond Vercel's available retention remains a follow-up. AWS account-wide budget notifications exist but are not a spending cap.

## Production cutover maintenance

Set `RAPIDAMENTE_MAINTENANCE=1` for Vercel Production and deploy before opening a pre-cutover production deployment to the public. The proxy serves a maintenance landing page, permits `/privacidad` and static assets, and returns 503 for game and API routes. It only activates for `VERCEL_ENV=production`; it does not freeze the legacy Lambda or database. Verify it from outside Vercel authentication, including a write endpoint, before relying on it. Keep the legacy game available until the coordinated freeze and import. Remove or change the variable and redeploy only after the imported data and launch prerequisites are verified. Once any new production write is accepted, rollback requires reconciling it before the old backend is restored.
API endpoints also reject requests during production maintenance at the server-handler layer, including Better Auth, as a safeguard in addition to proxy routing. This still does not replace verifying that all other writers to the legacy database are stopped.
