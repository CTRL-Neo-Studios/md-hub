# Phase 3: Realtime rooms and the editor

**Depends on:** phase 2, and the decision from phase 0.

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
