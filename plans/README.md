# md-hub plan

Google Docs for Markdown, self-hosted: a drive (workspaces, folders, sharing) with a collaborative
Markdown editor on top (live editing, comments, suggestions, version history, publishing).

Each phase file is self-contained: goal, what to build, exit criteria, what is left out.
Phases run in order unless "Depends on" says otherwise.

| Phase | File | Result |
|---|---|---|
| 0 | [00-suggestions-spike.md](00-suggestions-spike.md) | Document model decided (throwaway code) |
| 1 | [01-groundwork.md](01-groundwork.md) | Template bugs fixed, generic OIDC, layers, Docker, tests |
| 2 | [02-drive-kernel.md](02-drive-kernel.md) | Workspaces, nodes, grants, file browser |
| 3 | [03-realtime-editor.md](03-realtime-editor.md) | Live collaborative editing of notes |
| 4 | [04-sharing-guests.md](04-sharing-guests.md) | Share links, guests, anonymous editing policy |
| 5 | [05-comments.md](05-comments.md) | Anchored comment threads |
| 6 | [06-version-history.md](06-version-history.md) | Versions, diff, restore |
| 7 | [07-publish.md](07-publish.md) | Public read-only pages pinned to a version |
| 8 | [08-suggestions.md](08-suggestions.md) | Inline suggesting mode, accept and reject |
| 9 | [09-api-agents.md](09-api-agents.md) | API tokens and programmatic editing for LLMs |

Phase 0 is done (2026-12-11): see "Document model" below and [00-suggestions-spike.md](00-suggestions-spike.md).

## Decisions (settled with the owner)

1. **Editor:** `@type32/codemirror-rich-obsidian-editor` (CodeMirror 6). A note is one Yjs text holding Markdown.
   The TipTap editor from the Nuxt UI template is not used.
2. **One writer:** only md-hub writes notes. Programs and LLMs edit through md-hub's API (phase 9).
   The `.md` object in S3 is a one-way export.
3. **Drive is a platform:** other apps may be added later. Today this is only a dependency rule (invariant 1), not a plugin system.
4. **Tenancy:** isolated workspaces, for hosts who sell access and for enterprises. Accounts are global; a user has memberships.
5. **Anonymous access:** "anyone with the link" can view, comment or edit as a guest. This is a workspace policy and ships **off**.
6. **Suggestions:** Google-style inline: typing in suggesting mode puts the text in the document.
7. **Publish:** in the first version. A published page is pinned to a version and changes only on republish.
8. **Licence:** MIT, unchanged.

## Architecture

```mermaid
flowchart TB
  subgraph app[One Nuxt app, one process]
    md[layers/md: editor, suggestions, publish, edit API]
    drive[layers/drive: workspaces, nodes, grants, links, rooms, comments, versions]
    core[root app: OIDC login, users, instance roles]
    md --> drive --> core
  end
  browser <-->|HTTP| app
  browser <-->|WebSocket /api/v1/rooms, Yjs| drive
  drive --> pg[(Postgres)]
  drive --> s3[(S3-compatible storage)]
```

- **Root app** (existing `app/`, `server/`, `shared/`): identity and instance operator roles (`user`, `moderator`, `admin`).
- **`layers/drive`**: everything another app would also need. Knows nothing about Markdown.
- **`layers/md`**: the Markdown app. Opens nodes with mime type `text/markdown`.
- md-hub = root + drive + md. A future drive-hub = root + drive.

## Invariants

Every phase must keep these true. Each has a test where one is possible.

1. `layers/drive` never imports from `layers/md`. The md layer uses drive's server utils, HTTP API and Nitro hooks.
2. Every node belongs to exactly one workspace. Every node query filters by workspace, S3 keys start with
   `ws/<workspaceId>/`, and room names start with `<workspaceId>/`.
3. A grant's subject is a member of the node's workspace, all of its members, or a link. There are no cross-workspace grants;
   outsiders become guest members.
4. One function (`resolveRole`) decides access for every surface: HTTP, WebSocket, share link, API token.
5. Access only widens going down the tree. There are no deny grants.
6. The Yjs state in Postgres is the source of truth for a note. The `.md` in S3 is derived from it.
7. Everything that leaves a note (export, version, published page, API read) is the clean text: no pending suggestions.
8. One app instance. Rooms live in process memory.

## Document model

Decided by phase 0. Reference code: [00-spike/](00-spike/) (throwaway, not built by the app).

- **Text:** `doc.getText('content')` holds the Markdown: accepted text plus pending insertions. Nothing is written with Yjs
  formatting attributes.
- **Suggestion marks:** `doc.getMap('suggestions')`, one immutable entry per write, keyed by a random nonce:
  `{ id, by, name, kind: 'ins' | 'del', at, ranges: [client, clock, len][] }`. `ranges` are the Yjs item IDs of the characters
  the write inserted (`ins`) or marked for deletion (`del`). `by` is the subject id and `name` the author's name, both checked
  by the server; `id` groups writes into one suggestion. Entries are only created and deleted, never changed.
- **Why IDs, not attributes:** a mark follows its characters' identity, so concurrent edits cannot move it. Yjs 13 text attributes
  were tried first and fail: when an editor accepts a suggestion while its author keeps typing, the mark leaks onto the
  following accepted text, or the new characters lose theirs, and the server then rejects the author's valid update.
- **Clean text:** visible text minus `ins` characters, keeping `del` characters. One function, `cleanText`, used by every exit (invariant 7).
- **Review:** accept or reject deletes the right characters and the entries of that suggestion in one transaction. Entries written
  concurrently by the author have new nonces, so they survive and stay pending.
- **Binding:** a fork of `y-codemirror.next` 0.3.6's sync plugin (about 60 lines) plus a CodeMirror transaction filter. The fork
  writes the map entry in the same Yjs transaction as the text. Remote selections from `y-codemirror.next` are reused.
  Undo is `Y.UndoManager` over both types, run by md-hub's own `undoStep`: text an undo or redo puts back has new Yjs ids,
  so it gets a fresh `ins` entry in the same transaction.
- **Server check:** a suggester's update is decoded with `Y.decodeUpdate` and read against the live document, without a copy.
  It may only add text from the sender's own Yjs client ids, each character covered by a new `ins` entry of the sender;
  add `del` entries over visible accepted text; delete the sender's own pending text; and remove the sender's own entries.
  The server must record which Yjs client ids each connection uses and refuse an id already used by another connection.
- **Where the code lives:** `layers/md` (`shared/suggestions.ts` for the model and the check, used by client and server).
  The editor package gets only the rendering fixes listed in phase 8.

Measured on a 200 KB note with 20,000 edits of history and 50 pending suggestions (headless, Apple Silicon):

| Operation | ms |
|---|---|
| Server check of one suggester update | 4 |
| Full rebuild of marks (`spans`) | 3 |
| Attribute variant's check (copying the document) | 35 |

## Names used across phases

| Thing | Name |
|---|---|
| Node roles, low to high | `viewer`, `commenter`, `editor`, `owner` |
| Workspace roles | `owner`, `admin`, `member`, `guest` |
| Caller | `Caller` (`workspace`, optional `user`, `membership`, `link`, `token`) reads; `DriveAccess` (a member: `user` and `membership` set) changes the drive. `token` (`TokenScope`: `maxRole`, optional `nodeId`) caps roles in `nodeChain` and `withRoles` |
| API | `/api/v1/workspaces/<slug>/…` (members, invites, nodes, links, files, trash, shared, tokens), `/api/v1/links/<token>/…` (nodes, files), `/api/v1/guest`, `/api/v1/admin/workspaces`; comments at `…/nodes/<id>/threads` and `…/nodes/<id>/comments` under both prefixes; notes for programs at `…/nodes/<id>/note` (GET) and `…/nodes/<id>/edits` (POST) |
| API tokens | `mdh_` + 43 base64url characters, sent as `Authorization: Bearer …`; table `api_token` keeps the SHA-256 hash; suggestions made through one have `by` = `token:<tokenId>` and the token's name |
| Comment anchor (notes) | `{ start, end }`: Yjs relative positions as JSON (layers/md/shared/anchors.ts); a reply thread on a suggestion adds `suggestion: <id>` |
| Access check | `requireDriveAccess(event)` → `DriveAccess`, `requireLinkAccess(event)` → `Caller`, `resolveLink(token, user?)`, `nodeChain(caller, nodeId)`, `requireNodeRole(caller, nodeId, minRole)` (layers/drive/server/utils/access.ts, http.ts) |
| Room tokens | `session` for members; a share link's token otherwise |
| Room messages from the server | stateless JSON `{ type }`: `role` (with `role`, after each authentication), `comments`, `versions`; a refused suggestion closes the connection with reason `suggestion-refused` |
| Drive hooks for apps | `drive:room:seed`, `drive:room:stored`, `drive:room:content`, `drive:room:restore`, `drive:room:check` (layers/drive/shared/types/hooks.d.ts) |
| Room name | `<workspaceId>/<nodeId>` |
| Yjs types in a note's room | `doc.getText('content')`, `doc.getMap('suggestions')` |
| Current content in S3 | `ws/<workspaceId>/n/<nodeId>` |
| Version in S3 | `ws/<workspaceId>/v/<nodeId>/<versionId>` (not below the file's key: local disk storage cannot hold both) |
| Routes | `/w/<workspace>` and `/w/<workspace>/f/<folderId>` browser, `/w/<workspace>/n/<nodeId>` editor, `/s/<token>` and `/s/<token>/<folderId>` share link, `/s/<token>/n/<nodeId>` note through a link, `/p/<workspace>/<slug>` published, `/p/<workspace>/<slug>/_a/<nodeId>` its attachments |

## Stack facts checked on 2026-12-11

- The app runs Nuxt 4.7.1 on Nitro 3 (release candidate) with h3 v2. Nitro has `features.websocket`, backed by crossws 0.4.17 (installed).
- `@hocuspocus/server` 4.10.0 is built on crossws `^0.4.16` and needs `yjs ^13.6.8`. It has `handleConnection(ws, request, context)`,
  `openDirectConnection(documentName, context)` for server-side edits, `closeConnections(documentName)`, read-only connections,
  `broadcastStateless`, and the hooks `onAuthenticate`, `beforeHandleMessage`, `onLoadDocument`, `onStoreDocument`.
- The editor's own collab playground already binds with `yCollab(ytext, awareness, { undoManager })` from `y-codemirror.next` (0.3.6, Yjs 13).
- Yjs 14 (`@y/y`, release candidate) adds attributed rendering "e.g. suggestions", and the unreleased `y-codemirror.next` main branch draws it.
  It is not usable with Hocuspocus 4.10 today. Phase 0 treats it as the fallback.
- NuxtHub's blob storage has an S3 driver configured by `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`.
- `nuxt-authorization` 0.3.5 supports `allowGuest` abilities.
- `lib0` (a Yjs dependency) ships `simpleDiffString`, but it replaces one span from the first difference to the last.
  Phase 6 restores with `presentableDiff` from `@codemirror/merge` instead, which keeps unchanged text between changes.

## Deferred, by decision

Built-in password login, offline editing, end-to-end encryption, full-text search, per-character authorship in history,
multiple app servers, user groups, audit log, per-workspace single sign-on, billing, custom domains, an app registry,
an MCP server, email notifications, link passwords.

Two of these were in the earlier discussion and are cut here to keep the first version small:
- **User groups.** Grants go to one member or to all members. Add a `group` table when someone needs it.
- **MCP server.** A thin wrapper over the phase 9 API once that API is stable.

## Main risks

1. **Inline suggestions** decide the document model and need server-side validation of what commenters write. Phase 0 exists to find out early.
2. **Guest editing** on a public instance invites vandalism. It ships off, with size and rate caps (phase 4) and version history as the undo (phase 6).
3. **Nitro 3 is a release candidate.** The WebSocket bridge and session reading in phase 3 are the parts most exposed to changes.
