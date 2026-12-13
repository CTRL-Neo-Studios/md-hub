# Phase 3: Realtime rooms and the editor

**Depends on:** phase 2, and the decision from phase 0.

**Status:** done 2026-12-11 (see "Result"). Files were stored on local disk, not S3.

## Goal

Members open a note and edit it together, with cursors. Content survives restarts and is exported to S3 as Markdown.

## Rooms (in `layers/drive`)

Generic: a room is a Yjs document attached to a node. The drive does not know what is inside it.

- **Server:** one `Hocuspocus` instance (`@hocuspocus/server` 4.x) created in a Nitro plugin.
- **Transport:** enable `nitro.features.websocket`. One WebSocket route, `/api/v1/rooms`, forwards `open`, `message` and `close`
  to `hocuspocus.handleConnection(...)`, following the crossws bridge in the Hocuspocus docs.
- **Auth:** resolve the `Subject` from the session cookie on the upgrade request and pass it as the connection context.
  In `onAuthenticate`, parse the room name `<workspaceId>/<nodeId>` and call `resolveRole`:
  - no role: reject;
  - `viewer` or `commenter`: read-only connection (commenters gain validated writes in phase 8);
  - `editor` or `owner`: read-write.
- **Persistence:** table `room_state` (`roomName` primary key, `state` bytea, `updatedAt`), loaded in `onLoadDocument` and written in the
  debounced `onStoreDocument`. The whole state is rewritten each time.
  `shortcut: full-state rewrite per save; switch to an update log if notes reach megabytes.`
- **Hook:** after each save, call the Nitro hook `drive:room:stored` with the node and the document. Apps listen; the drive imports nothing from them.
- **Revocation:** when a grant, membership or node changes in a way that can lower access, call `hocuspocus.closeConnections(roomName)`.
  Clients reconnect and are authorised again.

## Markdown app (in `layers/md`)

- **Dependencies:** `@type32/codemirror-rich-obsidian-editor` (Nuxt module), `yjs` 13, `y-codemirror.next`, `@hocuspocus/provider`.
- **Page** `/w/<workspace>/n/<nodeId>`: the editor bound with `yCollab(ytext, awareness, { undoManager })`, as in the editor's own
  collab playground, with `ytext = doc.getText('content')`. Phase 8 swaps in the suggestion binding from `plans/00-spike/`;
  the stock binding is enough until then, and the `suggestions` map stays empty.
- **Presence:** name and colour in awareness; avatars of who is in the note.
- **Read-only:** viewers and commenters get a non-editable editor. The server enforces it regardless.
- **Export:** on `drive:room:stored`, write the note's text to `ws/<workspaceId>/n/<nodeId>` as `text/markdown` and update `node.size`.
  This is the single place note text leaves the document (invariant 7).
- **Import:** uploading a `.md` file creates a node with its bytes in S3. The first time its room loads with no saved state, seed the text from that object.
- **Wikilinks:** feed the editor's `internalLinkMap` from the workspace's note list.
- **Images:** paste or drop uploads through the drive API as a sibling node of the note and inserts an embed.
- **New note:** "New note" in the file browser creates an empty `text/markdown` node and opens it.

## Exit criteria

- Two browsers edit one note and see each other's cursors and text.
- After a server restart the note is intact.
- After the save debounce, the object in S3 equals the editor's text.
- A viewer's forged update is not applied. This is an automated test against the room server.
- Removing a member's grant ends their session on that note within seconds, and they cannot reconnect.
- An imported Obsidian note that is opened and not edited exports byte-for-byte identical.

## Not in this phase

Guests and links (phase 4), comments (5), versions (6), suggestions (8), offline editing, more than one app server.

## To verify first

- Reading the `nuxt-auth-utils` session from the WebSocket upgrade request under Nitro 3. If it cannot be done there, issue a
  short-lived room ticket over HTTP and send it as the Hocuspocus token.
- That Hocuspocus's `WebSocketLike` works with the peer object Nitro's handler provides on both Node and Bun
  (the Hocuspocus docs wrap the Bun peer by hand).

## Result

Where the code is: `layers/drive/server/utils/rooms.ts` (room server, room names, connection bridge), `layers/drive/server/api/v1/rooms.ts`
(the WebSocket), `layers/drive/server/plugins/rooms.ts`, table `room_state` (migration `0002_rooms.sql`); `layers/md/server/utils/notes.ts`
and its plugin, `layers/md/app/components/NoteEditor.client.vue`, the page `layers/md/app/pages/w/[workspace]/n/[nodeId].vue`.

What changed from the plan above:

- **No room tickets.** Nitro's `defineWebSocketHandler` takes a factory that receives the upgrade request's event, so the session cookie
  is read there (unsigned-in upgrades get 401) and the user rides in the Hocuspocus connection context. `onAuthenticate` checks the
  room itself. The provider still sends a dummy token because Hocuspocus expects one.
- **Revocation closes every open room of the workspace** (`drive:access:changed`, fired by moves, trash, delete, grant and membership
  changes). Hocuspocus 4 closes a room, not the socket, so the client calls `provider.authenticate()` when a room closes: it then gets
  its new role, or "no longer have access". Raising a role works the same way. `shortcut:` everyone in the workspace re-authenticates
  on any change.
- **Hooks instead of a single store hook:** `drive:room:seed` (empty room: the app fills it from the file) and `drive:room:stored`.
  `room_state` is keyed by node id, so deleting a node deletes its room.
- **Line breaks and BOM.** A seeded note gets `\n` line breaks and no byte order mark: CodeMirror counts `\r\n` as one character where
  Yjs counts two, and a BOM before `---` hides the frontmatter. The file keeps its bytes until the note is first edited, which is
  when the room is first saved.
- **Saving a note may pass the storage limit:** an edit cannot be refused after the fact, so `writeDriveFile` just records the new size.
- **Opening files is registered, not hard-coded:** app config `drive.open` (`text/markdown` → the note page) and `drive.create`
  ("New note") come from `layers/md/app/app.config.ts`. The drive still imports nothing from the md layer.
- **List renumbering** is done by the lowest client id among peers that can write; a reader's fix would be refused by the server.
- **Wikilinks** resolve by note name; two notes with one name in different folders: the first wins (`shortcut:` in `NoteEditor`).
  Image embeds come from every image the user can see in the workspace (`GET /api/v1/workspaces/<slug>/files?type=image/`).

Verified:
- `bun test` (23 tests). `rooms.test.ts` runs the real room server behind a crossws Bun adapter with real Hocuspocus providers:
  an editor's text is saved and loads back on a new server; a viewer is read-only and a forged update from it is dropped; removing
  a grant ends the session; a raised role becomes writable without reloading; outsiders, signed-out users, malformed rooms and a
  node paired with another workspace's id are refused; an empty room is seeded and opening it stores nothing.
  `notes.test.ts`: seeding and export, with size and storage use following the text.
- Built server (Node) against local Postgres with a mock OIDC provider, two browser sessions: an imported Obsidian note
  (BOM, CRLF, frontmatter) opens with its properties panel; text typed by one user appears for the other with their cursor and
  avatar; after the save debounce the stored file equals the editor text and size and storage follow; removing the second user's
  grant shows them "You no longer have access"; after a server restart the note is intact; a note opened and not edited is
  byte-for-byte identical to the upload; "New note" creates and opens a note; a wikilink to it navigates; `![[red.png]]` renders
  the image; a pasted image is uploaded next to the note and embedded; a viewer sees "View only" and cannot type; an unsigned
  WebSocket upgrade gets 401.

Found while testing:
- After one browser session hit a load error, Nuxt reloaded the page in a loop (about 40 server renders in two seconds), each render
  calling the session and profile APIs. That used up the configured rate limit (150 per 100 s per route), after which every
  signed-in page redirected to `/signin` until the window passed. The load error itself came from the test browser's cache.
  The rate limit counts the server's own render-time API calls, so it is easy to reach.

