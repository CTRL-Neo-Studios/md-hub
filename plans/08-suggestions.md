# Phase 8: Suggestions

**Depends on:** phases 0, 5 and 6.

**Status:** done 2026-12-13 (see "Result").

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

## Result

Where the code is: in `layers/md`, `shared/suggestions.ts` (model, `cleanText`, `listSuggestions`, `review`, the server check
`checkSuggesterUpdate`) and `shared/suggest-editor.ts` (sync plugin fork, transaction filter, marks, `undoStep`); the md
wiring in `server/utils/notes.ts`; the UI in `NoteEditor`, `NoteView` (mode switch) and `NoteComments` (suggestion cards).
In `layers/drive`, the room server (`server/utils/rooms.ts`) and the hook `drive:room:check`.

What changed from the plan above:

- **The check runs in Hocuspocus's `beforeSync` hook,** which hands over the update of a sync step 2 or update message already
  separated from the y-protocols framing, instead of decoding the raw message in `beforeHandleMessage`.
- **Entries carry the author's `name`,** checked by the server like `by`, for the hover card and the panel. The colour comes from
  the subject id. The hover card is the browser's tooltip ("Insertion suggested by bob, <time>").
- **The client learns its role from the room** (a stateless `role` message after each authentication): Hocuspocus's scope
  cannot tell a commenter from an editor. The editor appears once synced and the role is known, so a commenter never types
  in Editing mode.
- **A refused update closes the room connection with the reason `suggestion-refused`.** The client then shows "Your last change
  could not be saved" with a Reload button instead of reconnecting: its copy still holds the refused change and would be
  refused again. Hocuspocus logs each refusal with the reason.
- **Who suggests:** members with `commenter`, signed-in users with a commenter link, and visitors without an account with a
  commenter link when anonymous editing is on (otherwise phase 4 already caps them to `viewer`). A commenter without an
  identity stays read-only. Commenters cannot paste or drop images (uploading is an editor's write).
- **Undo is md-hub's `undoStep`, not y-codemirror.next's undo plugin.** Text that an undo or redo puts back gets new Yjs ids, so
  the step adds a fresh `ins` entry in the same transaction; y-codemirror.next's plugin restores the selection from inside the
  undo's transaction and is left out. The check accepts an `ins` entry over deleted text (a redo puts back the entry of text
  that is gone) and reads a map key from the item's neighbour (a redo writes it that way). Undoing a backspace inside your own
  suggestion brings the text back as a suggestion of its own.
- **A restore always rejects pending suggestions,** also when the version's text equals the current clean text
  (`restoreVersion` now calls the restore hook in that case too, without saving a version).
- **Replies to a suggestion** are a thread whose anchor adds `suggestion: <id>`. The card shows it while the suggestion is
  pending; after review it is an ordinary thread on the text (or "Original text removed").
- **Entries whose text an editor deleted stay in the map,** invisible, until someone accepts or rejects all.
- **Rendering fixes 1 to 3 are in the editor package 0.5.2:** a facet `forceSource` (ranges that render as Markdown source, as
  if the selection touched them) used by the callout, table, properties, list, task and inline syntax plugins; table cells
  resync after a write the filter changed, and focus moves to the main editor when a table turns into source. `NoteEditor`
  feeds it the ranges of the pending suggestions.

Verified:
- `bun test` (69 tests). `layers/md/shared/suggestions.test.ts`: the spike's 17 tests against the moved code (bun with
  happy-dom), random edits by two suggesters for the `cleanText` properties (accept all then clean = every suggestion
  applied; reject all then clean = original), undo and redo while suggesting accepted step by step by the server check, and
  the check on a 200 KB note under 10 ms. `layers/md/server/utils/suggest-rooms.test.ts`, through the room server: a
  commenter's suggestion and delete mark are applied and the commenter is told its role; refused are a plain insertion, a
  deletion of accepted text, a write outside the note, an entry under another author, accepting someone else's suggestion, a
  `del` entry over pending text and a write with another connection's Yjs client id; a guest with a commenter link suggests
  under their own id and cannot spoof another guest's; the file and `roomContent` (versions, publishing) get the clean text;
  a restore rejects pending suggestions. `versions.test.ts`: restoring the current text still rejects them.
- Editor package (before its release, on the branch that became 0.5.2): its `bun run test` (188 tests, 5 new) and
  `bun run test:types`.
- Built server against local Postgres with a mock OIDC provider, an owner and a commenter in two browsers: the commenter saw
  "Suggesting" and its typing and deletions showed on the owner's side in its colour with the hover text and as cards; the
  owner switched between Editing (plain text) and Suggesting (marked in the owner's colour); replied to a suggestion (the
  reply showed on the commenter's card), accepted one, rejected one; the commenter withdrew one (its reply thread moved to
  the comments as "Original text removed"); undo and redo of typing and backspacing as a commenter were accepted by the
  server; suggestions at the same spot by both stayed, in both browsers; the owner deleting a range holding a pending
  insertion left both browsers with the same text; the stored file and a named version had no pending text. With the editor
  fixes (from the branch before its release): a suggestion in a callout and a struck table cell showed on the other side
  with the block as source, a struck list marker showed as a raw `- `, and the callout went back to its widget after
  "Reject all".

Not verified: list renumbering by an Editing-mode peer; the properties panel and a table cell edited through the table widget
in a browser (covered by the editor branch's happy-dom tests only); two people typing at the same moment (the test browser
drops typed input in the tab without focus).
