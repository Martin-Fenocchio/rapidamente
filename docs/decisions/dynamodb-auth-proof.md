# DynamoDB authentication proof of concept

> Historical proof-of-concept record. DynamoDB authentication and real Google recovery have since been deployed and verified; see [authentication](../authentication.md) and [deployment](../deployment.md).

The production application still uses MongoDB. An isolated DynamoDB Local suite evaluates the community adapter `@datar-platform/better-auth-dynamodb` 0.3.0 with the project's Better Auth version. It exercises guest sessions, expiration, logout, forged cookies, origin checks, and a guest-to-Google callback with a synthetic identity and token exchange. A real Google login and production deployment remain to be verified.

The schema-derived indexes alone do not support Better Auth's provider-and-account lookup during Google callback. The proof explicitly adds an index on `account.providerId` and `account.accountId`; without it, Google sign-in fails. Any production schema must be provisioned with the same index map, and all authentication operations and concurrency behavior must be tested before cutover. This test does not establish that the adapter provides atomic transactions across Better Auth operations or that eventual-consistency behavior is safe for concurrent sign-ins.

The proof enables TTL for expiration, disables verification cleanup as required by the adapter's documented access patterns, and explicitly enables origin validation because Better Auth disables it by default in the test environment. DynamoDB TTL removal is asynchronous; tests verify the adapter rejects an expired session independently of physical deletion. No real account, token, or player data is used.

In a local race between two first-time callbacks for the same Google identity, the adapter's email uniqueness guard prevents duplicate users, but one callback can fail. Retrying succeeds with the same user in the local test. A separately injected failure while writing the OAuth account also recovers on retry. These results do not prove real AWS global-secondary-index propagation, every partial failure, or equivalent behavior under load; the application must surface retryable sign-in failures and real AWS staging must exercise these paths before release.

An additional one-off AWS smoke test in `sa-east-1` used a newly created, pay-per-request table and synthetic guests. All 15 sessions were readable immediately after creation; the temporary table was deleted and its removal checked. This small sample is not a guarantee of index propagation timing and did not test Google or production data.
