# Phase 6: Version history

**Depends on:** phase 3. Needed by phase 7.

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
