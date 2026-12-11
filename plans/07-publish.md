# Phase 7: Publish

**Depends on:** phase 6.

## Goal

Publish a note as a public read-only web page that stays fixed until the owner republishes.

## Build

### Storage (in `layers/drive`)

- Table `publication`: `nodeId` (primary key), `versionId`, `slug` (unique per workspace), `attachments` (json list of node ids), `publishedBy`, `publishedAt`.
- **Publish** creates a version of kind `publish` and points the publication at it. **Republish** does the same again.
  **Unpublish** deletes the row.
- Needs `owner` on the node and the workspace policy `publish`.

### Page (in `layers/md`)

- Route `/p/<workspace>/<slug>`, server-rendered, no sign-in. It reads the pinned version from S3 and renders it with the editor
  package's `comark` entry (adds the `comark` dependency).
- Title and description come from the note's frontmatter, falling back to its name.
- Cached by `versionId`, so a republish shows at once and nothing else invalidates it.

### What a published page may reveal

- **Wikilinks** point to another note's public page only if that note is published in the same workspace. Otherwise they render as plain text.
- **Attachments** are served from `/p/<workspace>/<slug>/_a/<nodeId>` only when the node id is in the publication's `attachments` list,
  which is computed from the pinned text at publish time. Nothing is served from a public bucket.
- Pending suggestions and comments never appear (invariant 7).

### UI

- A "Publish" action in the note: shows the public URL, the published time, whether the note has changed since, "Republish" and "Unpublish".

## Exit criteria

- A published page shows the pinned text. Edits made afterwards do not appear until republish.
- Unpublishing makes the URL return 404.
- A wikilink to an unpublished note renders as text; to a published one, as a link to its page.
- An attachment not referenced by the pinned version returns 404, as does any attachment of an unpublished note.
- With the `publish` policy off, publishing is refused and existing pages return 404.
- Trashing or deleting a note removes its publication.

## Not in this phase

Custom domains, themes, a site index or navigation across published notes, password-protected pages, search engine controls.
