# md-hub

Google Docs for Markdown, self-hosted: workspaces and folders with sharing, and a collaborative Markdown editor on top
(live editing, comments, suggestions, version history, publishing).

Work in progress. The design and the phases are in [plans/](plans/README.md). Today the app has sign-in through any
OpenID Connect provider, workspaces with members, a file drive (folders, uploads, sharing with roles, a trash),
collaborative Markdown notes (live editing with cursors, wikilinks between notes, image embeds, comment threads on
selected text, suggesting mode with accept and reject, version history with compare and restore), public pages for
published notes, sharing outside the workspace (share links, guests, and editing without an account), and API tokens
for programs and AI agents to read, edit and suggest. Sharing outside the workspace and publishing are workspace
settings that are off by default.

Built with Nuxt 4, Nuxt UI, NuxtHub (Drizzle on Postgres) and S3-compatible storage.

## Development

Requires [Bun](https://bun.sh) and Node 22 or later.

```bash
cp .env.example .env     # fill in NUXT_APP_SECRET and a sign-in provider (NUXT_OAUTH_GITHUB_* or NUXT_OAUTH_OIDC_*)
bun install
bunx nuxt db migrate     # creates the tables (embedded PGlite in .data/db when DATABASE_URL is unset)
bun run dev              # http://localhost:3000
```

| Script | Does |
|---|---|
| `bun run lint` | ESLint |
| `bun run typecheck` | `nuxt typecheck` |
| `bun run test` | `bun test` (tests next to the code, `*.test.ts`) |
| `bun run build` | Production build in `.output/` |

## Configuration

All settings are environment variables; `.env.example` lists them.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string. Required in production. |
| `NUXT_APP_SECRET` | Seals the session cookie. At least 32 characters. |
| `NUXT_OAUTH_GITHUB_CLIENT_ID`, `NUXT_OAUTH_GITHUB_CLIENT_SECRET` | Sign-in with GitHub: a GitHub OAuth app whose authorization callback URL is `https://<host>/api/v1/auth/github`. |
| `NUXT_OAUTH_OIDC_CLIENT_ID`, `NUXT_OAUTH_OIDC_CLIENT_SECRET`, `NUXT_OAUTH_OIDC_OPENID_CONFIG` | Your OpenID Connect provider. Register `https://<host>/api/v1/auth/oidc` as its redirect URL. |
| `NUXT_PUBLIC_OIDC_PROVIDER_NAME` | Name on the sign-in button. |
| `NUXT_S3_ACCESS_KEY_ID`, `NUXT_S3_SECRET_ACCESS_KEY`, `NUXT_S3_BUCKET`, `NUXT_S3_REGION`, `NUXT_S3_ENDPOINT` | File storage. Without a bucket, files are stored on local disk in `.data/blob`. |
| `NUXT_PUBLIC_SITE_NAME`, `NUXT_PUBLIC_SITE_URL` | Shown in the page title and links. |
| `NUXT_DRIVE_PERSONAL_WORKSPACES` | `true` (default) gives everyone a personal workspace at first sign-in. `false` for single-company installs. |

Set up GitHub, an OpenID Connect provider, or both; the sign-in page shows a button for each one configured. The
provider must share an email address (with GitHub, the account's primary address). A login whose email matches an
existing account only takes that account over when the provider marks the email as verified. Workspace invitations to
an address are accepted the same way: when someone signs in with that address verified.

Instance admins (user role `admin`) can list workspaces and set their storage and member limits through
`GET /api/v1/admin/workspaces` and `PATCH /api/v1/admin/workspaces/<id>/limits`. They get no access to workspace content.

## API for programs and AI agents

Members create tokens in a workspace's Settings, under "API tokens". A token acts as its member in that workspace, never
with more than the role picked for it, and is sent as `Authorization: Bearer mdh_…`. It works on every
`/api/v1/workspaces/<slug>/…` route about files and notes (listing, uploading, comments, versions, …), but not on
workspace settings or members. Tokens can also be limited to one folder (`nodeId` when created through
`POST /api/v1/workspaces/<slug>/tokens`). Each token may make 60 requests a minute.

Reading and editing a note:

```bash
curl -H "Authorization: Bearer $TOKEN" https://<host>/api/v1/workspaces/<slug>/nodes/<noteId>/note
# { "markdown": "# Plan\n…", "revision": "…" }

curl -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  https://<host>/api/v1/workspaces/<slug>/nodes/<noteId>/edits -d '{
    "mode": "suggest",
    "ifRevision": "…",
    "operations": [
      { "op": "replace", "find": "quick brown", "replace": "slow red" },
      { "op": "insert", "at": { "afterHeading": "Notes" }, "text": "A new line." }
    ]
  }'
```

- `markdown` is the clean text: pending suggestions are not in it.
- Operations: `replace` (`find` must occur exactly once), `insert` (`at`: `"start"`, `"end"` or `{ "afterHeading": "…" }`,
  which starts the text on the line after that heading), and `set` (the whole note, alone: only the parts that differ
  change). All operations match against the note as it was before the request and must not overlap; they are applied as
  one change that people with the note open see live.
- `mode`: `edit` (default) or `suggest`. Below `editor` (the member's role or the token's), it is always `suggest`.
  Suggestions made through a token carry the token's name, for someone to accept or reject. In `edit` mode, `set` first
  rejects pending suggestions.
- 409 when a `find` or heading matches zero or several times (`data.matches`), or when `ifRevision` is not the note's
  current revision; nothing is changed then.

## Self-hosting

md-hub runs as **one long-lived server process**: realtime editing keeps documents in memory. Serverless platforms and
several replicas behind a load balancer are not supported.

Serve it over **HTTPS** (a reverse proxy is fine). Session cookies are marked secure and the security headers tell
browsers to upgrade to HTTPS, so sign-in does not work over plain HTTP.

Uploads are limited to 8 MB per request by the security module's default.

With Docker:

```bash
cp .env.example .env     # fill it in, including POSTGRES_PASSWORD
docker compose up -d     # app on port 3000, Postgres in a volume
```

Without Docker: `bun run build`, then `node .output/server/index.mjs` with the variables above set.

On start the server applies any pending database migrations before it accepts requests, and exits if they fail.
Nothing secret is written into the build output; every setting is read when the server starts.

## Licence

MIT
