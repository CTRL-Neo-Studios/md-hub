# Phase 8: Suggestions

**Depends on:** phases 0, 5 and 6.

## Goal

Suggesting mode as in Google Docs: what you type appears inline as a suggestion, and an editor accepts or rejects it.

The model is fixed by phase 0 ("Document model" in the README). Start from the reference code in `plans/00-spike/`:
`suggest-ids.ts` (model, binding, review, server check), `suggest-ids.test.ts` (17 tests, all passing against it), `spike.vue` (two-peer page).

## Build

### Model and editor (in `layers/md`)

- Move the spike into `layers/md/shared/suggestions.ts` (model, `cleanText`, `review`, server check) and a client-side extension
  (the sync plugin fork, transaction filter, decorations). Validate map entries with zod in the server check; the spike casts them.
- **Mode switch:** editors and owners choose Editing or Suggesting. Commenters are always Suggesting.
- **Suggesting mode:** typing creates an `ins` entry; deleting accepted text creates a `del` entry and removes nothing; deleting inside
  your own pending insertion really deletes; someone else's pending text is left alone. A replacement puts the new text after the
  struck text, and both halves share one suggestion id.
- **Rendering:** pending insertions in the author's colour, pending deletions struck through, a hover card with author and time.
  The spike rebuilds all marks on every change (3 ms on 200 KB). `shortcut: full rebuild per change; make it incremental if large notes lag.`
- **Review:** accept or reject one suggestion, or all. Accepting needs `editor`. Authors can withdraw their own.
- **Panel:** suggestions appear in the comments side panel in document order. Replies to a suggestion are a comment thread tied to its id.
- **Undo:** `Y.UndoManager` over `content` and `suggestions` while suggesting. CodeMirror's history cannot undo a delete mark,
  because it changes no text.
- **List renumbering:** only a peer in Editing mode may be elected to renumber lists (`listRenumbering`); otherwise renumbering becomes suggestions.

### Rendering fixes (in the editor package)

Found in phase 0 with the live preview. Each is "fix in editor" unless marked.

1. **Block widgets hide marks.** A callout, table or properties panel renders as a widget, so marks inside it are invisible on every peer
   unless the cursor is inside. A block that contains a pending mark must render as source, or the widget must draw the marks.
2. **Table cell deletion is lost.** A suggester's backspace in a table cell changes nothing and records no mark. Typing in a cell and
   editing a property do become correct suggestions (the widgets already emit minimal changes), but are invisible per item 1.
3. **Struck syntax.** A delete mark on a list marker shows the bullet and a struck dash side by side. Syntax inside a `del` mark should render as source.
4. **Pending markup renders.** A pending `**new bold**` shows as bold with the insertion colour. *Accept.*
5. **Pending structure re-parses the note.** A pending opening fence turns the rest of the note into code for everyone until it is reviewed.
   *Accept for the first version:* it is visible and one click to reject.

### Clean text everywhere

- `cleanText` replaces the plain text read in the phase 3 export, so the `.md` in S3, versions, published pages and API reads never
  contain a pending insertion and always keep text that is only marked for deletion.
- **Restore and whole-note writes** (phase 6 restore, phase 9 `set`) reject all pending suggestions in the same transaction, then apply
  the diff against the clean text. Rejected suggestions are not kept; the version saved before a restore holds the clean text.

### Server enforcement (in `layers/drive`, rule supplied by `layers/md`)

- Commenters' connections to a note's room become read-write, but every update from them is checked in `beforeHandleMessage`
  before it is applied. The drive exposes a validation hook per room; the md layer provides the check from the spike.
- `beforeHandleMessage` receives the raw y-protocols message: decode the sync step 2 and update messages to get the Yjs update.
  Awareness messages are not checked.
- The connection records the Yjs client ids it writes with; an id another connection already used is refused.
- A failing update is dropped and the connection closed.
- Guests with a `commenter` link are covered by the same rule. `by` is the subject id the server resolved, never a name sent by the client.

## Exit criteria

- The spike's 17 tests pass against the moved code, in `bun test` or the project's runner.
- Automated `cleanText` properties: accepting everything then cleaning equals the text with every suggestion applied;
  rejecting everything then cleaning equals the original.
- Automated enforcement, through the room server: a commenter's plain insertion is refused; so are a deletion of someone else's text,
  removing another person's entry (accepting), a `del` entry over pending text, a write with another connection's Yjs client id,
  and any write outside `content` and `suggestions`. A valid suggestion from the same connection is applied.
- A suggester who keeps typing while an editor accepts their suggestion keeps the new characters pending, and the server accepts their update.
- Two people suggesting at the same spot both keep their suggestions, in both browsers.
- An editor deleting text that contains a pending insertion leaves a consistent document on all peers.
- Rendering fixes 1 to 3 done: in a callout, a table and the properties panel, pending marks are visible to every peer.
- The exported `.md`, a new version and a republished page contain no pending text.
- Checking a commenter's update on a 200 KB note stays within 10 ms (phase 0 measured 4 ms).

## Not in this phase

Suggestions on file names or folders, per-character authorship of accepted text, suggestion notifications.
