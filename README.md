# RápidaMente

Spanish-language daily mental arithmetic game, running as a Next.js application on Vercel with DynamoDB. Play at https://rapidamente.martinfenocchio.com/.

## Local development

Use Node.js 24 and npm. From this repository:

```sh
npm ci
cp -n .env.example .env.local
# Set the local database and authentication values described below.
npm run dev
```

Before starting the app, set `MONGODB_URI` to an isolated local MongoDB replica set, `MONGODB_DB` to an explicit development database name, and `BETTER_AUTH_SECRET` to a random secret of at least 32 characters in `.env.local`. Keep `BETTER_AUTH_URL=http://localhost:3000` unless using another local port. Never commit this file or use production credentials for tests. Open http://localhost:3000 after starting the app. MongoDB is the local default; production explicitly uses DynamoDB. For a manually provisioned DynamoDB Local setup, see [DynamoDB setup](docs/dynamodb-setup.md). Public ranking and private player data use separate endpoints.

Named guest play works without Google credentials. Google OAuth and recovery of an existing player have been verified in production; see `docs/authentication.md`. Production credentials are not needed for automated tests; integration tests start an isolated loopback replica set.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Next.js development server |
| `npm run build` | Production build |
| `npm start` | Run the production build |
| `npm run lint` | ESLint; no automatic file edits |
| `npm run typecheck` | TypeScript validation |
| `npm test` | Unit/component and pure domain tests |
| `npm run test:integration` | Isolated MongoDB and Better Auth integration tests |
| `npm run test:dynamodb` | Isolated DynamoDB Local integration tests |
| `npm run test:watch` | Watch unit/component tests |
| `npm run test:e2e` | Playwright desktop/mobile UI fixtures; build first |
| `npm run test:e2e:api` | Browser/API journeys with isolated MongoDB; build first |
| `npm run test:e2e:dynamodb` | Browser/API journeys with DynamoDB Local; build first |
| `npm run check` | Lint, typecheck, tests, production build |

For browser tests, install Chromium once with `npx playwright install chromium`. DynamoDB tests also need Java 21 and DynamoDB Local; see [testing](docs/testing.md). CI installs those prerequisites and browser system dependencies.

## Documentation

- [Engineering agreement](docs/ENGINEERING.md)
- [Architecture](docs/architecture.md)
- [Game rules](docs/game-rules.md)
- [API](docs/api.md)
- [Authentication](docs/authentication.md)
- [Backend migration](docs/backend-migration.md)
- [Testing](docs/testing.md)
- [Verified migration results](docs/validation.md)
- [Deployment and configuration](docs/deployment.md)
- [DynamoDB setup and operations](docs/dynamodb-setup.md)
- [Pending work](docs/PENDING.md)
- [Migration decision](docs/decisions/001-nextjs-migration.md)
- [Baseline observations](docs/baseline/README.md)

All behavior changes require appropriate automated tests and documentation updates. Additional games and ongoing operational improvements are future milestones.
