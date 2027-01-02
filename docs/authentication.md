# Better Auth

The free MIT-licensed Better Auth 1.7.8 framework replaces Firebase. It uses the same MongoDB deployment as game data but separate collections: `authUsers`, `authAccounts`, `authSessions`, and `authVerifications`. Existing game records remain in `users`, with an explicit `authUserId` mapping; existing IDs, totals, and history are preserved.

## Sessions and guest play

Named registration first establishes an anonymous Better Auth session, then creates its game profile. Cookies are signed and HttpOnly, using HTTPS security attributes in hosted environments. Private data and mutations validate the session on the server. Sessions expire after seven days and are refreshed according to Better Auth's session policy; cookie caching is disabled for server authorization. Logout invalidates the database session and clears local active-player data.

Guest sign-in does not prove ownership of a legacy browser ID. The app preserves an old local snapshot before asking the player to authenticate again. A verified Google login recovers an unambiguous email-linked legacy player. A guest without email cannot be safely recovered merely by presenting a name or raw ID; keep original snapshots/data available for a separately verified recovery process.

When a guest signs in with Google, a trusted server callback maps the verified account, transfers its new daily results transactionally, preserves an existing target day's result when dates overlap, and retires the source guest from rankings. Repeated linking does not double-count points. Retired guest sessions cannot submit new results. Source game records remain available for migration audit.

## Required configuration

- `MONGODB_URI` and explicit `MONGODB_DB` (server only).
- `BETTER_AUTH_SECRET`: random server-only signing secret of at least 32 characters.
- `BETTER_AUTH_URL`: trusted application URL; a Vercel preview can fall back to its platform-provided branch URL.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: enable Google OAuth when both are present. With neither configured, named guest play remains available and Google is shown as pending.

## Google setup

Create a Web application OAuth client in a Google Cloud project you control. Configure its consent audience and test users while in testing. Register the exact local and deployed redirect URIs, for example `http://localhost:3000/api/auth/callback/google` and `https://YOUR-STABLE-HOST/api/auth/callback/google`. A subpath deployment requires that subpath in the callback URL. Save the secret only in the ignored local environment and Vercel's appropriate environment scope.

Google OAuth was verified locally on 2026-12-29 and on the new Vercel deployment on 2026-12-30 as described below. Automated tests exercise real Better Auth guest cookies, expiry, logout, server authorization, verified recovery rules, and guest linking without impersonating a live Google user.

References: [Next.js integration](https://better-auth.com/docs/integrations/next), [MongoDB adapter](https://better-auth.com/docs/adapters/mongo), [Google OAuth](https://better-auth.com/docs/authentication/google), [Anonymous sessions](https://better-auth.com/docs/plugins/anonymous).

## Verified local Google sign-in — 2026-12-29

Google Auth Platform is configured in the controlled project `rapidamente-519214`, with an External audience in Testing. The Web application client is named `Rapidamente — Development`. The API User Data Policy, credential creation/storage, test-user addition, and port-3001 callback were explicitly approved. The credential ID and secret are saved in the ignored `.env.local` with owner-only permissions (0600); the temporary JSON download was removed after verifying both values were saved. At that local checkpoint no Google credentials had been uploaded to Vercel; hosted configuration was subsequently approved and completed.

Both local origins are registered: `http://localhost:3000` and `http://localhost:3001`. Their respective callbacks are `/api/auth/callback/google`. Port 3000 belongs to another application, so the manual test server runs at `http://localhost:3001`, with matching `BETTER_AUTH_URL`. The approved Google account is on the test-user list; the app remains in Testing.

The manual server uses an owned ephemeral loopback MongoDB replica set. It does not read production/preview player records. Its database and signing secret are temporary: stopping the server resets test profiles, scores, and sessions. A private local launcher is available at `.migration-private/google-local-server.mjs`; it uses the existing production build and reads Google credentials from `.env.local`.

Verified using a real Google account in Chrome:

- Google authorization and callback return successfully to Rapidamente.
- `/api/me` identifies the signed-in player with `isAnonymous: false`.
- A full page reload restores the signed-in account.
- Logout removes access to `/api/me` (the response is `UNAUTHORIZED`).
- A subsequent Google login restores the exact same player ID and points.

The browser was left signed in. Local configuration and authorization-URL checks also passed. These are manual provider checks; Google accounts are not used in automated CI. Real Google guest-to-account merging and production legacy-account recovery have not been manually verified. The existing integration tests cover those domain rules with synthetic fixtures.

## Hosted Google sign-in — 2026-12-30

The new `personal-7f10/rapidamente` Vercel project uses the stable URL `https://rapidamente.vercel.app` and Google callback `/api/auth/callback/google`. Google remains in Testing, so only listed test users can use Google login. With explicit approval, the Production environment contains the Google client, a new Better Auth signing secret, and the existing MongoDB credential, restricted in application configuration to `test_nextjs_preview`. The MongoDB credential may also have access to the original database; replace it with a least-privilege credential before broader access.

A real hosted Google login, session restoration after reload, logout and denied private access, and re-login restoring the same test player ID and points were verified in Chrome. The stable URL was initially publicly reachable despite standard Vercel Authentication, so protection was changed to all deployments; an unauthenticated request subsequently redirected to Vercel authentication. After switching Chrome to the project owner’s Vercel account, Google logout and re-login through the protected callback also passed; `/api/me` restored the same non-anonymous player ID and points. `vercel curl` created an automation bypass secret; it remains in Vercel project settings. This test used the separate test database, including earlier synthetic test players. Source player records were not copied.

Production legacy-account recovery and Google guest-to-account merging have not been manually verified. The original GitHub Pages/AWS game remains unchanged.

## Public privacy information

The `/privacidad` route describes the Google profile information used for account recovery, public ranking data, browser storage, service providers, backups and the current support contact. The home page links to it without requiring sign-in. Review the text and contact whenever data processing or providers change; the route must be publicly reachable on the production domain before using it in Google's consent configuration.
