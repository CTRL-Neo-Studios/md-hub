# Phase 8: Suggestions

**Depends on:** phases 0, 5 and 6.

## Goal

Suggesting mode as in Google Docs: what you type appears inline as a suggestion, and an editor accepts or rejects it.

This file assumes phase 0 chose candidate A (marks as Yjs text attributes). If it chose otherwise, phase 0 rewrites this file.

## Build

### Editor (in `layers/md`, or the editor package if phase 0 says so)

- **Mode switch:** editors and owners choose Editing or Suggesting. Commenters are always Suggesting.
- **Suggesting mode:** typing inserts marked text; deleting other text marks it for deletion; deleting inside your own pending insertion removes it.
- **Rendering:** pending insertions in the author's colour, pending deletions struck through, a hover card with author and time.
- **Review:** accept or reject one suggestion, or all. Accepting needs `editor`. Authors can withdraw their own.
- **Panel:** suggestions appear in the comments side panel in document order. Replies to a suggestion are a comment thread tied to its id.
- Behaviour of the properties panel and the table widget in suggesting mode follows the phase 0 list.

### Clean text everywhere

- `cleanText` replaces the plain text read in the phase 3 export, so the `.md` in S3, versions, published pages and API reads never
  contain a pending insertion and always keep text that is only marked for deletion.
- The phase 0 test list becomes the test suite for this function.

### Server enforcement (in `layers/drive`, rules supplied by `layers/md`)

- Commenters' connections to a note's room become read-write, but every update from them is checked in `beforeHandleMessage`
  before it is applied.
- The check itself is specific to notes, so the drive exposes a validation hook per room and the md layer provides the rule:
  the update may only add text marked as the sender's, delete the sender's own pending text, and add or remove the sender's own delete marks.
- A failing update is dropped and the connection closed.
- Guests with a `commenter` link are covered by the same rule.

## Exit criteria

- Automated `cleanText` properties: accepting everything then cleaning equals the text with every suggestion applied;
  rejecting everything then cleaning equals the original.
- Automated enforcement: a commenter's forged plain insertion is refused; so is a deletion of someone else's text, and an attempt to
  accept a suggestion. A valid suggestion from the same connection is applied.
- Two people suggesting in overlapping ranges both keep their suggestions, in both browsers.
- An editor deleting text that contains a pending insertion leaves a consistent document on all peers.
- The exported `.md`, a new version and a republished page contain no pending text.
- Checking a commenter's update on a 200 KB note stays fast enough for typing; the number from phase 0 is recorded here.

## Not in this phase

Suggestions on file names or folders, per-character authorship of accepted text, suggestion notifications.
