# Migration verification

> The sections below record historical verification checkpoints; their counts, pending gates and deployment descriptions are not a current status report. Production cutover and real Google recovery were subsequently verified; see [deployment](deployment.md), [testing](testing.md) and [pending work](PENDING.md).

Verified locally on 2026-10-14 with Node.js 24.21.0, Next.js 16.4.1, and React 18.3.1.

| Check | Result |
| --- | --- |
| `npm run lint` | Passed, zero warnings |
| `npm run typecheck` | Passed, including Next.js route types |
| `npm test` | 43 tests passed across nine files |
| `npm run test:integration` | 23 tests passed across three files |
| `npm run build` | Passed: screens and consolidated auth/player/result APIs |
| `npm run test:e2e` | 16 desktop/mobile Chromium UI cases passed |
| `npm run test:e2e:api` | Six desktop/mobile real API/database cases passed |
| `git diff --check` | Passed before each milestone commit |

The unit/component suite uses fixtures and controlled clocks. Integration tests own a MongoDB 8.0.17 loopback replica set and verify real transactions, duplicate concurrent submissions, rollback, verified legacy recovery, guest linking, signed sessions, expiry/logout, input rejection, and origins. Browser suites run production Next.js builds: one isolates the UI with API fixtures; the other uses actual Better Auth cookies and real MongoDB transactions. External requests are blocked. No production account or production database credential is used by automated tests.

The real browser suite exposed an unavailable-Google prompt and a background canvas intercepting logout; both were fixed and the complete suite passed. Earlier fixture browser checks failed on the shared GitHub runner with timeouts; CI now runs those animated screens sequentially and retains traces without automatic retries. Final remote results are recorded below after completion.

Desktop/mobile screenshots were inspected against the original UI during the initial migration. Layout, typography, logo, and controls were preserved. This was a manual visual review, not an exact pixel comparison; original and migration captures are in `docs/baseline/`.

## Release limits at the initial checkpoint

Google OAuth is disabled until the deferred client credentials are configured. Verified-identity recovery is integration-tested using synthetic legacy fixtures, but real OAuth and returning production players are not yet verified. Automated tests cover the migration's critical paths, not every legacy component, accessibility behavior, browser engine, or comprehensive anti-cheat rules.

At the initial migration checkpoint, no source player records had been queried or copied. The user later approved a source backup and isolated staging rehearsal; see `player-data-rehearsal.md`. The separate hosted preview database was created empty and does not contain copied production players. Live GitHub Pages and AWS traffic remain unchanged. Vercel GitHub integration and repository branch protection still require configuration.

The build warns that React 18 is deprecated by Next.js because the current card-flip dependency requires it. Legacy Sass test compilation warns about its older API. Both are documented follow-up work in `testing.md`.

## Hosted preview evidence

[Protected preview](https://rapidamente-cfyan98ws-personal-385b.vercel.app) deployed successfully from application commit `97f895d`. Twelve hosted checks passed: configuration, denied anonymous private access, real guest cookie, registration, owned-player retrieval, score persistence, first-result retention on retry, target-ID rejection, origin rejection, public-field projection, logout, and session invalidation. Verification created one synthetic player only in `test_nextjs_preview`; source records read: zero. Preview protection remains enabled.

The earlier database milestone passed [GitHub Actions run 38639197462](https://github.com/Martin-Fenocchio/rapidamente/actions/runs/38639197462). The browser verification milestone is undergoing [run 38642570978](https://github.com/Martin-Fenocchio/rapidamente/actions/runs/38642570978); consult its final result and the branch's latest run before merging. Deployment documentation commits trigger the same complete workflow.

A final session-restoration regression verifies that stale startup success/401 responses cannot overwrite a newly registered identity. Local tests cover both race outcomes and the normal restoration/legacy backup paths.

A subsequent mobile real-API CI case exceeded its overall 30-second budget during registration/countdown. Both suites now use a 60-second CI budget, one worker, and paused question clocks; retries remain disabled. The complete local 16 + 6 browser cases passed after these harness changes.

## Real Google OAuth follow-up — 2026-12-29

A real Chrome/Google sign-in passed against the local production-build app on port 3001 with an owned ephemeral loopback database. Verified callback completion, a non-anonymous server identity, session restoration after reload, denied private access after logout, and return to the same player ID/points after re-login. No production/preview player records were used. At that checkpoint credentials were local; hosted Google OAuth was subsequently verified, and production recovery was later rehearsed at the service layer. See `authentication.md` for setup and scope.

## Hosted Google OAuth — 2026-12-30

The new `personal-7f10/rapidamente` Production deployment at `https://rapidamente.vercel.app` uses the separate `test_nextjs_preview` database. A real Google test account successfully signed in, was recognized as non-anonymous by `/api/me`, survived a page reload, lost private access after logout, and returned to the same player ID and points upon signing in again. `/api/config` reported Google enabled and unauthenticated `/api/me` returned 401. No legacy production player records were read or copied.

The stable URL initially responded without Vercel Authentication, so protection was explicitly enabled for **all** deployments. An unauthenticated request then returned a 302 to Vercel sign-in. After signing into the owning Vercel account, logout and real Google re-login passed again through the protected callback; `/api/me` returned the same non-anonymous player and points. Google is still in Testing, and legacy-account recovery and live cutover remain separate release gates.
