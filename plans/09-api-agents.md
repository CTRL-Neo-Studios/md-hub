# Phase 9: API tokens and programmatic editing

**Depends on:** phase 8 for suggestion mode. Token auth and plain edits need only phase 3.

**Status:** done 2026-12-13 (see "Result").

## Goal

Programs and LLMs read and edit notes through md-hub, under the same access rules as people, without disturbing anyone editing live.

## Build

### Tokens (in `layers/drive`)

- Table `api_token`: `id`, `userId`, `workspaceId`, `name`, `tokenHash`, `maxRole`, `nodeId` (optional: limits the token to one subtree),
  `expiresAt`, `lastUsedAt`, `revokedAt`.
- `Subject` gains `{ kind: 'token', token, membership }`. Its role on a node is the lower of the member's role and `maxRole`.
- Sent as `Authorization: Bearer …`. `resolveSubject` accepts it on every existing drive route, so listing, creating notes,
  comments and versions work with a token as they are.
- Members create and revoke their own tokens in settings. The secret is shown once.
- A request rate cap per token.

### Reading and editing notes (in `layers/md`)

- `GET /api/v1/nodes/<id>/content` returns the clean Markdown and a revision tag.
- `POST /api/v1/nodes/<id>/edits` takes a list of operations and applies them in one change through
  `hocuspocus.openDirectConnection(roomName)`:

  | Operation | Meaning |
  |---|---|
  | `replace` | Replace `find` with `replace`. `find` must match exactly once, or the request fails with 409 and the match count. |
  | `insert` | Insert text at the start, at the end, or after a named heading. |
  | `set` | Replace the whole note. Only the changed spans are touched (`replaceText` in layers/md/shared/text.ts, as restore does). Rejects pending suggestions first (phase 8). |

- `mode` is `edit` or `suggest`. A `commenter` token is always `suggest`, so "the LLM proposes, a person accepts" needs nothing extra.
  Suggestions go through the same marking code as the editor (map entries over the server connection's Yjs client id), with `by` set to the token's subject.
  `find` and heading lookups run against the clean text.
- An optional `ifRevision` makes the request fail with 409 if the note changed since it was read.

## Exit criteria

- With a `commenter` token, an edit request creates suggestions that appear live in an open browser, labelled with the token's name.
- With an `editor` token, an edit leaves other people's cursors and comment anchors outside the changed span in place.
- A `find` that matches zero or several times returns 409 and changes nothing. A stale `ifRevision` does the same.
- A revoked or expired token returns 401. A token never exceeds its member's role, and a subtree token gets 404 outside its subtree.
- A token from one workspace gets 404 on another workspace's nodes.

## Not in this phase

An MCP server (a wrapper over these endpoints once they are stable), webhooks, OAuth applications, tokens owned by a workspace instead of a member.

## Result

Where the code is: `layers/drive/server/utils/tokens.ts` (create, list, revoke, `resolveToken`, the rate cap), table
`api_token` (migration `0007_tokens.sql`), routes `/api/v1/workspaces/<slug>/tokens` (GET, POST, DELETE `<id>`), the
`token` caps in `nodeChain`, `withRoles` and `listDriveFiles` (access.ts, nodes.ts), `requireDriveAccess` (http.ts) and
`DriveTokens` in the workspace settings. In `layers/md`: `server/utils/edits.ts` and the routes
`…/nodes/<id>/note` (GET) and `…/nodes/<id>/edits` (POST).

What changed from the plan above:

- **`Subject` is `Caller`** (phase 4 named it so): a token makes a `DriveAccess` with `token: { id, name, maxRole, nodeId }`.
  The cap and the subtree live in `nodeChain` and `withRoles`, the two places every role comes from, plus the workspace-wide
  file list; listing the root with a subtree token shows only the token's node.
- **Routes keep the workspace prefix:** `/api/v1/workspaces/<slug>/nodes/<id>/note` and `…/edits`, not `/api/v1/nodes/<id>/…`.
  A token of another workspace gets 404 there. `…/content` already returned the file's bytes; `note` returns
  `{ markdown, revision }` as JSON.
- **Tokens work on nodes, not on running the workspace:** renaming, policies, deleting it, members and invites answer 403
  to a token, and token routes and workspace listing/creation take a signed-in member only.
- **Operations all match against the clean text as it was before the request** and must not overlap (400); `set` must be
  alone. In suggest mode the clean text does not change, so this is the only rule that works for both modes.
- **The revision is the SHA-256 of the clean text:** a new suggestion does not change it, so `ifRevision` guards what `find`
  matches against.
- **Suggestions made through a token** have `by` = `token:<tokenId>` and the token's name; comments made through one have
  the member as author with the token's name in brackets. Each change (one `replace`, or one span of a `set`) is its own
  suggestion, accepted or rejected separately.
- **`insert` after a heading** starts the text on the line after the heading. `shortcut:` a `#` line inside a code block counts
  as a heading.
- **Rate cap:** 60 requests a minute per token (in memory), under the per-address cap of the security module.
- **The settings page** creates tokens for the whole workspace, with a role and an expiry; limiting one to a folder is done
  through `POST …/tokens` with `nodeId`.

Verified:
- `bun test` (77 tests). `tokens.test.ts`: a viewer token of an owner gets 403 on edits and lists the root as viewer; an editor
  token of a commenter stays commenter; a token cannot rename the workspace; a subtree token gets 404 outside its folder, sees
  only its folder at the root and in the file list, and cannot create at the root; through `requireDriveAccess` a token of
  another workspace gets 404, an unknown, expired, revoked token or one whose member left gets 401 (and works again once
  the member is back, until revoked); the third request over a cap of two gets 429; other members neither see nor revoke it.
  `edits.test.ts`: an editor token's replace and two inserts give the expected text, keep a comment anchor elsewhere on its
  words, and return the revision a read then gives; a `find` matching zero or several times, a missing heading, a stale
  revision and overlapping operations change nothing (409, 409, 409, 400) and the 409 says which operation and how many
  matches; a commenter token asking for `edit` gets suggestions under the token's name, its second `find` ignores the first
  suggestion's pending text, the clean text stays the same, and accepting gives the edited text; `set` rejects pending
  suggestions and keeps an anchor outside the change; a viewer reads but cannot edit.
- Built server against local Postgres with a mock OIDC provider: a token created in Settings was shown once and listed
  with role, scope and expiry; with the note open in the browser, an edit request with that commenter token showed both
  suggestions at once, struck and inserted, titled and carded "Writing assistant"; zero and seven matches and a stale
  revision gave 409 with nothing changed; the token got 404 on the member's other workspace, 403 renaming the workspace and
  401 on the token routes; an editor token's edit appeared in the open note as plain text; revoking in Settings made the
  token answer 401.

Not verified: a remote person's cursor next to an API edit in a browser (the anchors test covers the same relative positions).
