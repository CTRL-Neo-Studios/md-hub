# Phase 9: API tokens and programmatic editing

**Depends on:** phase 8 for suggestion mode. Token auth and plain edits need only phase 3.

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
