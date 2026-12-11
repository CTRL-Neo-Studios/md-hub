# Phase 5: Comments

**Depends on:** phase 4 (guests can comment).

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
