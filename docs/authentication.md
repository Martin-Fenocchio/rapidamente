# Better Auth

Better Auth replaces Firebase. Production stores identity and session data in the DynamoDB auth table via `@datar-platform/better-auth-dynamodb`; the MongoDB adapter remains available for local development and isolated tests. The player table maps the authenticated identity and a normalized verified email to a player profile. The locked dependency versions are in `package-lock.json`.

## Sessions and guest play

Named registration first establishes an anonymous Better Auth session, then creates its game profile. Cookies are signed and HttpOnly, using HTTPS security attributes in hosted environments. Private data and mutations validate the session on the server. Sessions expire after seven days and are refreshed according to Better Auth's session policy; cookie caching is disabled for server authorization. Logout invalidates the database session and clears local active-player data.

Guest sign-in does not prove ownership of a legacy browser ID. When an old local snapshot is available on the same browser origin, the app preserves it before asking the player to authenticate again; browser storage does not automatically transfer between the old and new domains. A verified Google login recovers an unambiguous email-linked legacy player. The owner chose to exclude old accounts without email from the migration; new guest play is separate.

When a guest signs in with Google, a trusted server callback maps the verified account, transfers its new daily results transactionally, preserves an existing target day's result when dates overlap, and retires the source guest from rankings. Repeated linking does not double-count points. Retired guest sessions cannot submit new results. Source game records remain available for migration audit.

## Required configuration

- A configured persistence provider: production uses DynamoDB; the MongoDB provider requires server-only `MONGODB_URI` and an explicit `MONGODB_DB`. See [DynamoDB setup](dynamodb-setup.md).
- `BETTER_AUTH_SECRET`: random server-only signing secret of at least 32 characters.
- `BETTER_AUTH_URL`: trusted application URL; a Vercel preview can fall back to its platform-provided branch URL.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: enable Google OAuth when both are present. With neither configured, named guest play remains available and Google is shown as pending.

## Google setup

Create a Web application OAuth client in a Google Cloud project you control. Configure its consent audience and test users while in testing. Register the exact local and deployed redirect URIs, for example `http://localhost:3000/api/auth/callback/google` and `https://YOUR-STABLE-HOST/api/auth/callback/google`. A subpath deployment requires that subpath in the callback URL. Save the secret only in the ignored local environment and Vercel's appropriate environment scope.

Google OAuth was verified in staging and on the public production domain. The Google consent audience is in production mode. Automated tests exercise real Better Auth guest cookies, expiry, logout, server authorization, verified recovery rules, and guest linking without impersonating a live Google user.

References: [Next.js integration](https://better-auth.com/docs/integrations/next), [MongoDB adapter](https://better-auth.com/docs/adapters/mongo), [Google OAuth](https://better-auth.com/docs/authentication/google), [Anonymous sessions](https://better-auth.com/docs/plugins/anonymous).

## Historical verification — local Google sign-in, 2026-12-29

The following describes the configuration and results at that checkpoint, not the current production settings.

At that checkpoint, Google Auth Platform was configured in project `rapidamente-519214` with an External audience in Testing. The Web application client is named `Rapidamente — Development`. The API User Data Policy, credential creation/storage, test-user addition, and port-3001 callback were explicitly approved. The credential ID and secret are saved in the ignored `.env.local` with owner-only permissions (0600); the temporary JSON download was removed after verifying both values were saved. At that local checkpoint no Google credentials had been uploaded to Vercel; hosted configuration was subsequently approved and completed.

Both local origins are registered: `http://localhost:3000` and `http://localhost:3001`. Their respective callbacks are `/api/auth/callback/google`. Port 3000 belongs to another application, so the manual test server runs at `http://localhost:3001`, with matching `BETTER_AUTH_URL`. The approved Google account was on the test-user list; the app was then in Testing.

The manual server uses an owned ephemeral loopback MongoDB replica set. It does not read production/preview player records. Its database and signing secret are temporary: stopping the server resets test profiles, scores, and sessions. A private local launcher is available at `.migration-private/google-local-server.mjs`; it uses the existing production build and reads Google credentials from `.env.local`.

Verified using a real Google account in Chrome:

- Google authorization and callback return successfully to Rapidamente.
- `/api/me` identifies the signed-in player with `isAnonymous: false`.
- A full page reload restores the signed-in account.
- Logout removes access to `/api/me` (the response is `UNAUTHORIZED`).
- A subsequent Google login restores the exact same player ID and points.

The browser was left signed in. Local configuration and authorization-URL checks also passed. These are manual provider checks; Google accounts are not used in automated CI. At that checkpoint, real Google guest-to-account merging and production legacy-account recovery had not been manually verified. The existing integration tests cover those domain rules with synthetic fixtures.

## Historical verification — hosted Google sign-in, 2026-12-30

The following describes the test deployment at that checkpoint. The current production domain and database are documented in [deployment](deployment.md).

At that checkpoint, the new `personal-7f10/rapidamente` project used `https://rapidamente.vercel.app` and Google was in Testing. With explicit approval, its then-production environment had a Google client, a Better Auth signing secret and a MongoDB credential, configured for `test_nextjs_preview`. The credential could also have access to the original database. Current production configuration and credential follow-ups are in [deployment](deployment.md) and [pending work](PENDING.md).

A real hosted Google login, session restoration after reload, logout and denied private access, and re-login restoring the same test player ID and points were verified in Chrome. The stable URL was initially publicly reachable despite standard Vercel Authentication, so protection was changed to all deployments; an unauthenticated request subsequently redirected to Vercel authentication. After switching Chrome to the project owner’s Vercel account, Google logout and re-login through the protected callback also passed; `/api/me` restored the same non-anonymous player ID and points. `vercel curl` created an automation bypass secret; it remains in Vercel project settings. This test used the separate test database, including earlier synthetic test players. Source player records were not copied.

At that checkpoint, production legacy-account recovery and real Google guest-to-account merging were still unverified. Both were subsequently checked: guest linking in staging and legacy-account recovery in production.

## Public privacy information

The `/privacidad` route describes the Google profile information used for account recovery, public ranking data, browser storage, service providers, backups and the current support contact. The home page links to it without requiring sign-in. Review the text and contact whenever data processing or providers change; the route is publicly reachable on the production domain and is registered in Google's consent configuration.
