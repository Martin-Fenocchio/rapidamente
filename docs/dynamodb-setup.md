# DynamoDB setup and operations

Production and the protected preview use separate AWS DynamoDB tables in `sa-east-1`; MongoDB remains the default provider for local compatibility. The completed cutover, current domain and rollback warnings are in [deployment](deployment.md). The staging tables contain real rehearsal data and test activity: never treat them as a pristine backup or promote them to production.

## Provider configuration

Set `RAPIDAMENTE_DATABASE_PROVIDER=dynamodb`, `RAPIDAMENTE_DYNAMODB_ENVIRONMENT` to `local`, `staging`, or `production`, and `RAPIDAMENTE_DYNAMODB_REGION` to a region. The application derives `rapidamente-<environment>-players` and `rapidamente-<environment>-auth`; it does not create or migrate tables at startup. On Vercel, production must use the production namespace and preview must use staging; `AWS_ROLE_ARN` is required and local endpoints are forbidden. Team-scoped OIDC provides short-lived credentials. The Vercel application role is restricted to its environment's player and auth tables and cannot access the archive.

For a manually provisioned DynamoDB Local instance, use the `local` namespace and set `RAPIDAMENTE_DYNAMODB_LOCAL_ENDPOINT` to a loopback HTTP URL such as `http://127.0.0.1:8000`. The app supplies dummy AWS credentials. For isolated tests, the harness starts DynamoDB Local and creates its own tables; follow [testing](testing.md). Outside Vercel, the production namespace requires `RAPIDAMENTE_ALLOW_PRODUCTION_DATABASE=1`: do not set it for development or automated tests.

`infrastructure/dynamodb.json` defines players, auth and private migration-archive tables. Player and archive keys are `pk`/`sk`. Better Auth uses its adapter's derived indexes and TTL on `__ba_ttl`; the schema test checks for drift. Tables use on-demand billing and are retained on stack deletion or replacement. Production has deletion protection and point-in-time recovery enabled. Recovery has storage costs; restoring auth data can revive sessions, so invalidate sessions as part of any auth restore.

`infrastructure/vercel-oidc.json` and `infrastructure/vercel-role.json` define the team-scoped identity provider and the environment-specific role. Access checks were performed during rollout, including denial of the archive and staging tables to the production role. The project is not Git-linked and preview variables apply to all previews, so allow only trusted preview deployments until preview scoping or isolation is implemented.

## Import history and safeguards

The 2027-01-02 production cutover archived and verified 15 email-linked original records, producing 12 profiles after applying the approved higher-total policy to three duplicate pairs. The 54 email-less records were excluded. The importer did not modify the original MongoDB records. An owner-only local email-linked backup and the production archive are recovery references; a local file is not an independently encrypted off-machine backup. See [deployment](deployment.md) and [the rehearsal](player-data-rehearsal.md) for scope and evidence.

`scripts/import-dynamodb-staging.ts` is a dry run by default, targets only the fixed staging tables, and validates the private manifest and source digest before writing. `scripts/import-dynamodb-production.ts` also defaults to a dry run; `--apply` targets only the fixed production tables, verifies the AWS account and approved duplicate hashes, requires the legacy Lambda concurrency to be zero, waits longer than its timeout, checks source stability, creates and verifies a protected local backup, writes the archive and player plan conditionally, and verifies both destination and source. Both writers refuse unexpected contents or previously used auth tables. The production importer has already run: **do not rerun it against the active tables**. The Lambda check cannot stop direct database clients or other writers.

The live DynamoDB database has accepted new authentication writes. Never unfreeze the old Lambda or switch traffic back to MongoDB without first pausing and reconciling all new writes. Retention, restore drills and eventual retirement of legacy credentials are tracked in [pending work](PENDING.md).

## Limits and cost

The leaderboard uses a strongly consistent, paginated scan of the players table, sorts in the application and returns at most 500 profiles. The scan also reads history and mapping items, costs more as data grows, and is not a transactional snapshot. The guest-linking coordinator is resumable and was tested in staging; operational monitoring and broader failure rehearsal remain follow-ups.

An account-wide monthly USD 20 budget with actual and forecast alerts existed at cutover. A budget is an alert, not a spending cap, and it covers other projects. Confirm delivery and choose a project-specific threshold if needed. Dependency audit results can change; rerun `npm audit` and review actionable findings rather than relying on a historical count.
