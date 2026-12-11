# Phase 1: Groundwork

**Depends on:** nothing.

## Goal

A template that signs in correctly, runs in Docker against Postgres and S3, has a place for the two layers, and can run tests.

## Build

### Fix what is broken today

- **Sign-in loop.** `app/pages/signin.vue` is empty and uses `signin-if-session-invalid`, so a signed-out visit redirects to itself.
  Use `home-if-session-valid` and add a button linking to the login route.
- **CI.** `.github/workflows/ci.yml` runs `bun run lint`, which does not exist. Add `@nuxt/eslint` and a `lint` script, as the Nuxt UI templates do.
- **Ban ability.** `banUser` in `shared/abilities/userAbilities.ts` lets a moderator ban an admin. Require the target to rank below the caller.
- **README.** Replace the stock starter text; it says pnpm and the project uses bun.

### Generic OIDC in place of Logto

- Rename `server/api/v1/auth/logto.get.ts` to `oidc.get.ts`. Read the client id, secret and discovery URL from `runtimeConfig.oauth.oidc`
  (env `NUXT_OAUTH_OIDC_*`) and remove the unused `runtimeConfig.oauth.github`. Update `.env.example`.
- **Close the email merge hole.** Today a login is linked to an existing row by email alone. Link by email only when the provider
  sends `email_verified: true`; otherwise refuse the login with a clear message. This matters from phase 2 on, because invitations are claimed by email.
- **Require an email claim.** The handler stores `""` when there is none, and `email` is unique, so the second such user fails to insert.

### Structure

- Create `layers/drive` and `layers/md` (Nuxt registers `layers/*` automatically), each with its own `nuxt.config.ts`.
- Add an ESLint `no-restricted-imports` rule so files under `layers/drive` cannot import from `layers/md` (invariant 1).
- Auth and users stay in the root app.

### Self-hosting

- Switch NuxtHub blob storage to the S3 driver (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`). Remove `@vercel/blob`.
- Add a `Dockerfile` and a `docker-compose.yml` with the app, Postgres and an S3-compatible store.
- **Migrations at start-up.** Both `applyMigrationsDuringBuild` and `applyMigrationsDuringDev` are off, and a container image cannot
  reach the database at build time. Decide and document how a self-hoster's container applies migrations when it starts.
- State in the README that the app must run as one long-lived server process (invariant 8). Serverless targets are not supported.

### Tests

- Use `bun test` for pure logic (no new dependency). Add a `test` script and a CI step.
- First test: the corrected `banUser` rule.

## Exit criteria

- Signing in through a generic OIDC provider works end to end; a signed-out visit to `/signin` shows the page.
- A login whose email matches an existing user but is unverified is refused.
- `docker compose up` gives a working instance that stores an uploaded file in the S3 store.
- CI is green for lint, typecheck and test.

## Not in this phase

Workspaces, nodes, the editor. Built-in password login.

## To verify while building

- How NuxtHub 0.10 can apply migrations when the server starts in a self-hosted container.
- That the S3 driver works against the chosen S3-compatible store with a custom endpoint and path-style addressing.
