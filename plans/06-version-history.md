# Phase 6: Version history

**Depends on:** phase 3. Needed by phase 7.

**Status:** done 2026-12-13 (see "Result").

## Goal

See earlier states of a note, compare them with now, name them and restore them.

## Design

A version is a full copy of the note's clean Markdown in S3. Notes are small, full copies are simple, and restoring is an ordinary edit.
The drive stores versions as opaque bytes handed over by the app.

## Build

### Storage (in `layers/drive`)

- Table `node_version`: `id`, `nodeId`, `kind` (`auto`, `named`, `publish`, `restore`), `label`, `size`, `contentHash`, author, `createdAt`.
- Bytes at `ws/<workspaceId>/n/<nodeId>/v/<versionId>`. They count toward the workspace's storage use.
- API: list, read one, create named, rename, delete (named and auto only), restore.
- `shortcut: every version is kept; add thinning of old automatic versions when storage use shows it is needed.`

### When versions are made (in `layers/md`)

- **Automatic:** on `drive:room:stored`, if the text changed (by hash) and the newest automatic version is older than ten minutes.
- **Named:** on request, with a label.
- **Before a restore:** the current text is saved first, so a restore can itself be undone.

### Restore

- Needs `editor`.
- Applied on the server through `hocuspocus.openDirectConnection(roomName)` as one change: `simpleDiffString(current, target)` from `lib0`
  gives the changed middle, and only that span is replaced. Once phase 8 exists, `current` is the clean text and pending suggestions
  are rejected in the same change (phase 8, "Clean text everywhere").
- People in the note see it as a normal edit. Cursors and comment anchors outside the changed span stay where they are.

### UI

- A history panel: versions with time, author and label; automatic versions grouped by day.
- Selecting one shows it read-only with changes against the current text, using `@codemirror/merge`.
- Actions: name, restore, delete.

## Exit criteria

- Editing a note produces an automatic version; an unchanged note produces none.
- Restoring an old version brings its text back, and a second browser sees the change live.
- Automated: after a restore, a comment anchored outside the changed span resolves to the same words.
- Restoring creates a `restore` version holding the text from just before.
- A viewer can read versions but cannot restore.

## Not in this phase

Who wrote each part of the text, thinning of old versions, versions of non-note files, restoring comments or suggestions.

## Result

Where the code is: `layers/drive/server/utils/versions.ts`, table `node_version` (migration `0005_versions.sql`), routes under
`/api/v1/workspaces/<slug>/nodes/<id>/versions`; in `layers/md`: `server/utils/notes.ts` (`autoVersion`, `restoreNote`,
`noteContent`), `shared/text.ts` (`replaceText`), components `NoteHistory`, `NoteVersionDiff` and the History tab in `NoteView`.

What changed from the plan above:

- **Version bytes live at `ws/<workspaceId>/v/<nodeId>/<versionId>`,** not below the file's key: with storage on local disk a
  key cannot be both a file and a folder, and the first automatic version failed to save. Found in the browser test.
- **Restore changes every differing span, not one.** `simpleDiffString` replaces everything from the first difference to the
  last, so a comment between two changed places was lost. Restore uses `presentableDiff` from `@codemirror/merge` (already
  needed for the diff view) and applies all its changes in one transaction. `lib0` is no longer a direct dependency.
- **The drive asks the app for the bytes** through two hooks: `drive:room:content` (the app turns the room's document into bytes:
  the note's text) and `drive:room:restore` (the app makes the document hold given bytes). `drive:room:stored` now also passes
  the author of the last change (from the connection), which automatic versions record.
- **Named versions read the room without opening it** (`roomContent`): a direct connection would save the room when it closes,
  which rewrites the file of a note that was never edited.
- **Automatic versions** compare with the newest version of any kind, and wait ten minutes after the last automatic one. So
  editing that stops within ten minutes of an automatic version is captured only by the next save after that.
- **Permissions:** viewers list and read; editors save named versions, rename, delete and restore. Naming an automatic version
  makes it a named one. Restoring a version equal to the current text does nothing.
- **Members only.** Versions have no share-link routes and the History tab is not shown through a link: a link must not show
  text removed before the note was shared.
- **Storage:** named versions must fit the workspace's limit (413); automatic and restore versions are counted even past it.
  Deleting a version, or the note for good, frees its bytes.
- **Live list:** version changes send `{ "type": "versions" }` to the note's room, like comments.

Verified:
- `bun test` (41 tests). `versions.test.ts`: changed text makes one automatic version with its author, unchanged text none, and
  a second within ten minutes none; a restore in an open room (a server-side connection held open the whole time) brings back
  the version's text, keeps a comment anchor between two changed spans on its words, saves the previous text as a `restore`
  version, and writes the file; a viewer reads versions and gets 403 on restore; restoring the current text saves nothing;
  `restore` versions cannot be deleted; storage use follows versions and drops to zero when the note is deleted for good, with
  no bytes left. `anchors.test.ts` now replaces text before and after an anchor the way a restore does.
- Built server against local Postgres with a mock OIDC provider, two browsers (owner, a member with `viewer`): typing made one
  automatic version by alice, reopening without editing made none; saving "Draft 1", adding a line, and picking "Draft 1"
  showed the added line in red in the diff; Restore removed the line in the viewer's editor without reloading, and added a
  "Before a restore" version holding the text with the line; the viewer saw the history and the diff with no Restore button,
  and got 403 restoring or deleting through the API.

Not verified: comparing the stored file with the restored text in the browser (the check raced the server shutdown); the
automated test covers it. The diff view shows Markdown in a monospace editor without the note's styling.
