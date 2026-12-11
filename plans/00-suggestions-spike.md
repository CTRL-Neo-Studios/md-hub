# Phase 0: Suggestions spike

**Status:** done 2026-12-11. Chosen: **candidate A'** (ID-range marks in a side map, Yjs 13). See "Result" at the end.

## Goal

Decide how a pending suggestion is stored in a note, before any schema or server code depends on it.
The code is throwaway. The outputs are a written decision and a test list.

## Where

A copy of the editor repo's `playground/app/pages/collab.vue`: two editors in one page, each on its own `Y.Doc`, synced without a server.

## Candidate A (try first): marks as Yjs text attributes, on Yjs 13

Pending text lives in `doc.getText('content')`. A suggested insertion is real text carrying an attribute; a suggested deletion is
existing text carrying an attribute. Nothing is removed until an editor accepts.

```
insert:  ytext.insert(pos, text, { sug: { id, by, kind: 'ins' } })
delete:  ytext.format(pos, len,  { sug: { id, by, kind: 'del' } })
```

Questions to answer, each with a small scripted check:

1. **Binding.** `y-codemirror.next` 0.3.6 writes plain inserts. Does it tolerate attributed text and attribute-only changes coming from
   the other peer? What is the smallest wrapper or fork that lets a local insert carry attributes?
2. **Suggesting mode.** With a CodeMirror transaction filter: typing becomes an attributed insert; deleting someone else's text becomes
   a delete mark and removes nothing; deleting inside your own pending insertion really deletes.
3. **Rendering.** A CodeMirror state field builds decorations from the text's delta: inserted text coloured per author, deleted text struck through.
4. **Clean view.** `cleanText(ytext)`: drop `ins` ranges, keep `del` ranges. Accept and reject as plain text operations.
5. **Live preview.** The editor renders pending text as Markdown. Record what looks wrong: a pending `**`, a pending fence, a pending
   deletion of a list marker, edits made through the properties panel and the table widget.
6. **Concurrency.** Two suggesters overlapping; an editor deleting text that contains a pending insertion; accepting while the author is
   still typing in it; undo with `Y.UndoManager` and with CodeMirror history (the playground has `?yundo=1` for this).
7. **Enforcement.** Given a raw update from a commenter, can the server tell that it only adds text marked as the sender's, only deletes
   the sender's own pending text, and only adds delete marks? Try applying it to a scratch copy of the document and inspecting the delta.
   Measure the cost on a 200 KB note.

## Candidate B (only if A fails): Yjs 14 attributions

`@y/y` 14 release candidate with the `y-codemirror.next` main branch, which already draws attributed inserts and deletes.
Blocked today by Hocuspocus 4.10 requiring Yjs 13, so choosing B also means choosing another sync server or waiting.

## Candidate C (only if A and B fail)

Suggestions as anchored replacements outside the text ("select text, propose a replacement"). This changes decision 6
in the README, so it goes back to the owner first.

## Exit criteria

- A "Document model" section added to `plans/README.md` stating: the chosen candidate, the attribute shape, how the binding is
  wrapped, how the server validates commenter updates, and whether the suggestion extension lives in the editor package or in `layers/md`.
- A list of `cleanText` cases written as failing tests, to carry into phase 8:
  accept all then clean equals the text with every suggestion applied; reject all then clean equals the original.
- A list of live-preview problems from question 5, each marked "fix in editor", "accept" or "disable for suggesters".
- Phase 8 updated if the spike changed its scope.

## Not in this phase

Any server, persistence, permissions or UI polish.

## Result

Run headless (vitest with happy-dom, real `EditorView`s and `Y.Doc`s) and in the editor's playground in a browser,
in a throwaway clone of the editor repo. The reference code is kept in [00-spike/](00-spike/).

| Question | Candidate A (attributes) | Candidate A' (ID ranges) |
|---|---|---|
| 1. Binding | Stock 0.3.6 shows attributed text, but its plain inserts **inherit** the mark on their left: an editor typing after a suggestion extends it | Stock binding works unchanged for editors; suggesters need the sync-plugin fork |
| 2. Suggesting mode | Works with the fork and a transaction filter | Same |
| 3. Rendering | Works | Works |
| 4. Clean text, accept, reject | Works | Works |
| 6. Concurrency | **Fails**: accepting while the author types leaks the mark onto the next accepted character (both client-id orders tried) | Passes, both orders |
| 6. Undo | `Y.UndoManager` works | `Y.UndoManager` over both types works |
| 7. Server check | Needs a copy of the document: 35 ms per update on 200 KB, and **rejects valid updates** after the race above | Reads the decoded update against the live document: 4 ms, no false rejects |
| 5. Live preview | Same for both; five problems, listed with their verdicts in phase 8 under "Rendering fixes" | |

Why A fails: Yjs 13 stores attributes as format items around a run, and an insert with an attribute equal to its neighbour's writes no
format item at all, so a character's mark depends on where concurrent format items land. A' never asks where a character is,
only which Yjs item it is.

A' is in effect a small version of Yjs 14's attributions on Yjs 13, so candidate B was not needed. Moving to Yjs 14 later would replace
the map with native attributions; the rest of the design stays.

Cost of A': one map entry per write (per keystroke while suggesting). Entries are deleted on review; the deleted entries leave small tombstones.
