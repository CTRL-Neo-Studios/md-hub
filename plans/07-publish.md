# Phase 7: Publish

**Depends on:** phase 6.

**Status:** done 2026-12-13 (see "Result").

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

## Result

Where the code is: `layers/drive/server/utils/publications.ts`, table `publication` (migration `0006_publish.sql`), the attachment
route `layers/drive/server/routes/p/[workspace]/[slug]/_a/[nodeId].get.ts`; in `layers/md`: `server/utils/publish.ts`
(rendering, sanitizing, attachments), routes `…/nodes/<id>/publication` (GET, POST, DELETE) and
`/api/v1/published/<workspace>/<slug>`, the page `app/pages/p/[workspace]/[slug].vue` and `NotePublish` in the note's header.

What changed from the plan above:

- **Rendering is to HTML on the server** (`@comark/html` with the editor package's `ofm` plugin), shown with `v-html`. Added
  dependencies: `comark` and `@comark/html` 0.10 (the editor package asks for `^0.9`; its `ofm` plugin works with 0.10).
- **Sanitizing is an allow-list.** comark's default security plugin removes event handlers and script links but keeps
  `<script>` and `<iframe>` written in a note. The page is on the app's own origin, so publishing passes its own allow-list of
  Markdown tags; scripts, frames, forms, buttons, SVG and styles are dropped, unknown tags keep their text. Inline `style`
  attributes are removed. The editor's tags (`wikilink`, `internal-embed`, `hashtag`, callouts) become plain HTML.
- **The cache holds the version's text, not the page**, keyed by version id. Links to other published notes are worked out on
  each request, so a link appears as soon as the other note is published, without republishing this one.
- **`attachments` stores `{ id, name }`,** the images the pinned text embeds (`![[name]]`) that the publisher can see in the
  workspace, matched by name like the editor. The page serves them by id and they show their current bytes; a trashed or
  deleted image is 404.
- **Addresses come from the note's name** (`My Note.md` → `my-note`, `-2` and so on when taken) and stay when the note is renamed
  or republished. There is no way to choose the address yet.
- **Trashing removes the publication** of the note and of everything below it; restoring from the trash does not bring it back.
  Unpublishing keeps the `publish` versions in the history.
- **Who sees what:** members with `viewer` see whether a note is published, its address and whether it changed since; only
  owners publish, republish and unpublish. The `publish` switch is now in Settings.

Verified:
- `bun test` (45 tests). `publish.test.ts`: rendering drops `<script>`, `<iframe>`, `onerror`, script links, `style` and forms;
  wikilinks become links only for published notes; only attached images get a `src`; title and description come from the
  frontmatter. Publishing is refused with the policy off; an edit saved after publishing shows only after republishing, and
  `changed` says so; the page is gone with the policy off and after unpublishing; only the embedded image is served, not
  another image (also not through an unpublished note's address), and not once trashed; trashing the note removes the page.
- Built server against local Postgres with a mock OIDC provider: the Publishing switch in Settings; Publish in the note showed
  the address, time and "shows the note as it is"; the page, opened from a host without the session cookie, had the
  frontmatter title and description, a link to the published note and plain text for the unpublished one, the embedded image,
  the callout, and no script; the other image and an unpublished note's page and attachment were 404; a later edit appeared only
  after republishing; with the policy off the page and its image were 404 and publishing was refused (403); unpublishing and
  trashing a published note made their pages 404.

Not verified: a note embedding another note (`![[Other]]`) is shown as its name, not inlined.
