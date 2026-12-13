# Phase 5: Comments

**Depends on:** phase 4 (guests can comment).

**Status:** done 2026-12-12 (see "Result").

## Goal

Threads anchored to a range of text, visible live, with authorship the server guarantees.

## Design

Comments are ordinary database rows, not shared Yjs data. In a shared document any writer could alter another person's comment,
which matters once guests can comment. Rows also allow "all open comments" queries later and work without loading the note.

Only the anchor uses Yjs: a start and end **relative position** into the note's text, stored as JSON. Clients resolve it against
the live document, so it follows the text through edits.

## Build

### Storage and API (in `layers/drive`)

The drive stores the anchor as opaque JSON, so comments work for any future app.

| Table | Columns that matter |
|---|---|
| `comment_thread` | `id`, `nodeId`, `anchor` (json), `quote`, author (`kind`, `id`, `name`), `resolvedAt`, `resolvedBy` |
| `comment` | `id`, `threadId`, author (`kind`, `id`, `name`), `body`, `editedAt`, `deletedAt` |

- `quote` is the anchored text at creation time, shown when the anchor's text has since been deleted.
- **Permissions:** read with `viewer`; create, reply and resolve with `commenter`; edit and delete your own; delete anyone's with `editor`.
- **Live updates:** after each write, the server sends a small stateless message to the node's room (`broadcastStateless`),
  and clients refetch the changed thread.

### Editor (in `layers/md`)

- Comment on the current selection; the client creates the two relative positions.
- A CodeMirror decoration highlights anchored ranges; clicking one opens its thread.
- A side panel lists threads in document order, with reply, edit, delete, resolve and reopen. Resolved threads are hidden by default.
- A thread whose anchor has collapsed is listed as "original text removed" with its quote.

## Exit criteria

- Automated, with two Yjs documents: an anchor still resolves to the same words after inserts before it, inserts inside it,
  and concurrent edits; it collapses cleanly when its text is deleted.
- A comment posted in one browser appears in another without reload.
- A viewer's post is refused with 403. A guest's comment carries the guest's name. Nobody can edit another person's comment through the API.
- Comments survive a server restart and a version restore outside their range.

## Not in this phase

Mentions, email or in-app notifications, reactions, comments on files other than notes (the storage allows it; no UI).

## Result

Where the code is: `layers/drive/server/utils/comments.ts`, tables `comment_thread` and `comment` (migration `0004_comments.sql`),
routes `…/nodes/<id>/threads` and `…/nodes/<id>/comments` under both `/api/v1/workspaces/<slug>` and `/api/v1/links/<token>`;
`layers/md/shared/anchors.ts` (`createAnchor`, `resolveAnchor`), `layers/md/app/composables/useNoteComments.ts`, components
`NoteView` (editor and panel, used by both note pages), `NoteComments` (the panel) and the comment marks in `NoteEditor`.

Details the plan left open:

- **Author** is `{ kind: 'user' | 'guest', id, name }`, taken on the server from the account, or from the guest identity in the
  session cookie. "Your own" means the same kind and id, so a guest keeps editing their comments for as long as their session
  lasts, and another visitor who picks the same name cannot. A visitor without a name gets 400 "Choose a name first".
- **Editing and deleting your own needs `commenter`** too: someone whose access dropped to `viewer` cannot change old comments.
- **Deleting** marks the comment deleted; a thread whose last comment is deleted is removed.
- **Live updates:** the drive calls the hook `drive:comments:changed`; the rooms plugin sends `{ "type": "comments", "threadId" }`
  to the node's room. Clients refetch all of the note's threads, not only the changed one (one small request). Clients cannot
  send these messages to each other: Hocuspocus refuses broadcasts from clients.
- **Anchors:** the start sticks to the first character, the end to the last, so text typed at either edge stays outside.
  An anchor whose characters are all deleted resolves to nothing; the thread is then listed last, as "Original text removed".
  Resolved threads are not highlighted.
- **Comment on selection** works in read-only editors too (commenters and viewers cannot edit text).
- `lib0` is now a direct dependency (the anchor test uses its `simpleDiffString`; phase 6 restores with it).

Verified:
- `bun test` (38 tests). `anchors.test.ts` (two Yjs documents): anchored words survive inserts before, inside and at both
  edges, concurrent edits on both peers, and a whole-text replacement made the way a restore will make it (one
  `simpleDiffString` change outside the range); deleting the text, even on the other peer, collapses the anchor.
  `drive.test.ts`: a viewer cannot post or resolve (403); nobody edits another person's comment, the node's owner included;
  a commenter cannot delete someone else's, an editor can; the last deleted comment removes its thread; a guest's comment
  carries the name and id passed from their session, and another guest id cannot edit it; a thread is reached only through
  its own node. `rooms.test.ts`: a new thread reaches a reader in the note's room as a stateless message.
- Built server against local Postgres with a mock OIDC provider, three browsers (owner, a member with `commenter`, an
  anonymous guest through a commenter link): a comment on a selection in the commenter's read-only editor appeared in the
  owner's panel and as a highlight without reloading; a reply went the other way; text inserted before the anchor left it on
  its words; through the API, the owner and the commenter could not edit each other's comments (403), the commenter could not
  delete the owner's (403), and after being lowered to `viewer` could not post (403); the guest's comment showed as
  "Gina, guest"; deleting the anchored text showed "Original text removed: “jumps”"; after a server restart the threads and
  their highlights were back; resolving hid a thread and its highlight, and "Resolved" showed it with "Resolved by alice".

Not verified: "survives a version restore" is only the automated whole-text replacement above; phase 6 builds restore.
Selections in the browser tests were made by script (the test browser's mouse drag did not select), not by dragging.
