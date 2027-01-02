# Application architecture

## System at a glance

The public application at [rapidamente.martinfenocchio.com](https://rapidamente.martinfenocchio.com/) runs Next.js App Router on Vercel. Route Handlers in the same repository provide the API; production stores application and Better Auth data in AWS DynamoDB in `sa-east-1`. Vercel exchanges a short-lived OIDC token for a table-scoped AWS role. Google is the external identity provider. The former GitHub Pages site redirects to the new domain; its Lambda backend is frozen, and MongoDB is retained as a recovery reference. See [deployment](deployment.md) for the verified cutover and current operational boundaries.

```mermaid
flowchart LR
  Browser[Browser: game and local cache] -->|same-origin HTTPS| Next[Next.js on Vercel]
  Browser -->|sign in| Google[Google OAuth]
  Google -->|callback| Next
  Next -->|OIDC role| Players[DynamoDB players]
  Next -->|OIDC role| Auth[DynamoDB auth]
  Archive[DynamoDB migration archive] -.->|not accessible to app role| Next
```

## Frontend

`src/app` owns `/`, `/game`, `/score`, `/players`, `/privacidad`, and `/lab`; the last is unavailable in production. Existing feature screens are loaded with SSR disabled because they use browser state, WebGL, timers and charts. The server initially renders a loading shell. `src/features` groups the onboarding, game, score and player screens; shared components live in `src/components`, rules in `src/utils`, and static assets in `public`. `src/lib/assets.ts` handles an optional base path, while `src/lib/legacy-route.ts` accepts known legacy hash routes and rejects unknown destinations.

The browser calls same-origin APIs; it does not receive DynamoDB credentials or decide which player owns an update. Better Auth supplies a signed, database-backed session. Browser storage contains display/cache data such as `userID`, `userPoints`, `points`, `timestamp`, and `GOOGLE_SIGNED_IN`; none of these authorizes writes. `pendingScore` stores a bounded result and an identity marker for retry. `/api/me` restores the authoritative profile after reload, and identity changes do not replay a pending score for a different player. A result that crosses midnight can expire and currently needs an explicit recovery policy.

## Server and persistence

`src/server/db/provider.ts` selects the persistence implementation. MongoDB remains the default for local compatibility, but Vercel production and the protected staging preview explicitly select DynamoDB. `src/server/db/dynamodb.ts` validates environment/table boundaries: a Vercel production deployment can use only production tables, a preview only staging, and local endpoints must be loopback-only. See [DynamoDB setup](dynamodb-setup.md).

The production tables are separate for players, Better Auth, and the private migration archive. The application role can access the first two, not the archive. Player items use a `pk`/`sk` pair:

| Key | Purpose |
| --- | --- |
| `PLAYER#<id>` / `PROFILE` | Name, total, revision, and linking state |
| `PLAYER#<id>` / `HISTORY#...` | Preserved legacy history entries |
| `PLAYER#<id>` / `DAY#<date>` | New daily result, ordered for history |
| `PLAYER#<id>` / `LEGACYDATE#...` or `LEGACYISO#...` | Guard against recording an existing legacy day twice |
| `AUTH#<auth-id>` / `MAP` | Session identity to player mapping |
| `EMAIL#<normalized-email>` / `MAP` | Verified-email recovery mapping |

`src/server/players/dynamodb/service.ts` composes identity resolution, snapshots, results, rankings and guest linking. New results use a conditional transaction to record the first result per date and update the total and revision together. A strong read of the profile before and after history queries detects concurrent changes; it is not a general database-wide snapshot. Guest linking locks the two profiles, transfers non-duplicate days in resumable steps, retains the target day on conflict, and retires the guest from rankings. Read [authentication](authentication.md) before changing these invariants.

The leaderboard scans and sorts the players table, including non-profile items read by the scan, and returns at most 500 public entries. Strong reads improve item visibility but do not make the whole scan a transactional snapshot. Cost and latency grow with table size; see [pending work](PENDING.md).

## Security and maintenance

`src/app/api` validates session ownership, request origin and input; [API](api.md) describes the contracts. The server accepts bounded daily results but does not independently verify every answer. During production maintenance, `src/proxy.ts` serves a landing page, permits the privacy page and static assets, and rejects other paths; API handlers independently reject requests as a second safeguard. Maintenance does not freeze other database writers.

Analytics and Sentry browser reporting are optional and enabled only when their public configuration is supplied. Vercel retains runtime logs according to the plan; the post-cutover check found no configured log drains. Do not assume long-term error monitoring is configured. External services and production data are excluded from automated tests.
