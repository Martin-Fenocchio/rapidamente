# Testing

## Run checks

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:dynamodb
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:e2e:api
npm run test:e2e:dynamodb
```

Node.js 24 is the development/CI target. Playwright starts its own production server on port 4181 and fails if that port is already occupied. Build before browser tests. The production-build base path must be empty for the current browser-suite configuration; a subpath deployment needs a separate smoke check.

The DynamoDB Local suite needs Java 21 and the official [DynamoDB Local download](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html). Extract the archive and set `DYNAMODB_LOCAL_DIR` to the extracted directory before running the command. Set `DYNAMODB_JAVA` if Java is not on your path. The harness creates a fresh in-memory database on a loopback port with dummy credentials; it does not use AWS credentials or production data. CI installs both prerequisites. Production uses the DynamoDB provider; MongoDB remains an independently tested local alternative.

## Isolation

Vitest configuration is independent of Next.js and Sentry. It uses jsdom for browser components and a Node environment for mocked route-handler tests. Component tests stub external requests; integration tests use their own database. Component tests mock Next.js navigation where needed. History is cleared between tests, and clocks are controlled for timing/date cases.

Playwright covers desktop Chromium and a Pixel 7 viewport, using a fixed Wednesday date and controlled browser clocks. Same-origin API requests receive test fixtures in the UI suite. All non-local browser requests are blocked, including analytics. The legacy AWS bridge has been removed. No database or personal login is required.

## Coverage

- Daily history storage, first-attempt retention, and next-day access.
- Weekday challenge selection, timing constants, and arithmetic correctness of the entire bank.
- Unique answer options, correct/wrong answers, exact deadlines, and timer cleanup.
- Registration awaiting completion, failure recovery, required input, and entry navigation.
- Pending-score single-flight behavior, cache refresh, retry persistence, and stale startup responses after registration.
- Signed sessions, expiry/logout, verified recovery/linking, origin checks, input validation, transaction rollback, and duplicate concurrent results.
- Legacy hash routing, rejecting unknown/external routes.
- Browser journeys: registration/reload and failed registration, ten correct answers, wrong answer/daily blocker, direct route guard, timeout, failed-save retry, leaderboard/hash links/refresh, and desktop/mobile home assets.

The current suite is a migration safety net, not exhaustive coverage of every legacy component. Real Google OAuth and returning-player recovery have also been checked manually in staging and production; they are not exercised against Google in CI. Broader cross-device game rules, other browser engines, accessibility, and remaining calendar/streak edge cases require more coverage.

Backend-service and authentication milestones: `npm run test:integration` now exercises real MongoDB transactions in an ephemeral loopback replica set. It never reads production environment files. First run downloads MongoDB 8.0.17; later runs reuse the cached binary. The suite now includes 23 service/session/endpoint/configuration cases.

## CI and evidence

`.github/workflows/ci.yml` runs lint, tests, production build, typecheck, and all three browser suites on pushes to main and codex/nextjs-migration and on pull requests. It retains Playwright reports and traces on failure. Remote checks run after each pushed milestone. CI runs browser cases sequentially to avoid competing graphics workloads on its shared runner; retries remain disabled. Repository branch-protection settings still need these checks marked required.

`docs/baseline/` contains pre-migration screenshots and original check results. Browser runs attach current home screenshots in the test report. Review screenshots visually rather than interpreting a successful capture as proof of visual equivalence.

Known tooling debt: React 18 is temporarily retained because `react-card-flip` declares React 18 peers. Next.js 16 supports it but emits a deprecation warning; replace that component and migrate to React 19 in a separate tested change. Legacy Sass imports emit deprecation warnings. Explicit-any lint exceptions are scoped to existing graphics and a few legacy helpers; rule-of-hooks, unused-variable, and TypeScript checks remain active. Hook dependencies are enforced for App Router and game components; remaining legacy hook dependency auditing should be tightened as those hooks are refactored.

## Real API browser suite

`npm run test:e2e:api` uses `scripts/e2e-server.ts` to start a production Next.js server on port 4182 with an ephemeral MongoDB replica set. Six desktop/mobile journeys exercise real cookies and persistence. External requests are blocked; Google OAuth is not faked in production. The current date is used to avoid passing a stale daily challenge in future CI runs. Browser clocks pause only after the first question module loads, so slow assertions cannot consume its deadline; controlled advances exercise countdowns/timeouts, and clocks resume before result navigation. This avoids freezing dynamic module loading.

The database-service suite, real API browser suite, and fixture UI suite all remain separate so failures identify the layer involved. CI runs every suite and preserves the Playwright reports and traces on failure.

`npm run test:e2e:dynamodb` runs those real API browser journeys on desktop and mobile against an in-memory DynamoDB Local instance and the production Next.js build. It requires the same `DYNAMODB_LOCAL_DIR` and Java setup as `npm run test:dynamodb`. The test server uses a separate local port, dummy AWS credentials, fresh synthetic data and a random signing secret. CI runs this suite in addition to the MongoDB and fixture suites. The Google callback test uses a synthetic provider response; real Google login was separately verified in staging and production.

The DynamoDB browser suite allows 120 seconds per test in CI (30 seconds locally). A shared-runner mobile run exceeded the former 60-second overall limit after score persistence, idempotent retry, reload and history assertions had passed; its final daily-blocker visibility check was still pending. Local and subsequent CI runs passed without retries. The longer overall budget accommodates runner contention while individual assertions keep their existing shorter deadlines.
