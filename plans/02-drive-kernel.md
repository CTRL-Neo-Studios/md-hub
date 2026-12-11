# Phase 2: Drive kernel

**Depends on:** phase 1.

**Status:** done 2026-12-11 (see "Result"), except S3 itself: files were stored through the local-disk driver.

## Goal

Workspaces, a tree of folders and files, sharing between members, and a file browser. No editor yet.
Everything lives in `layers/drive`.

## Schema

Replaces the unused `file` table.

| Table | Columns that matter |
|---|---|
| `workspace` | `id`, `slug` (unique), `name`, `personal`, `policies` (json), `limits` (json), `storageBytes` |
| `membership` | `workspaceId`, `userId`, `role` (`owner`, `admin`, `member`, `guest`); primary key on both ids |
| `invite` | `workspaceId`, `email`, `role`, `tokenHash`, `expiresAt` |
| `node` | `id`, `workspaceId`, `parentId` (null at the root), `kind` (`folder`, `file`), `name`, `mimeType`, `size`, `createdBy`, `trashedAt` |
| `grant` | `nodeId`, `subjectType` (`member`, `all_members`), `userId` (null for `all_members`), `role` |

- `policies`: `guestLinks`, `anonymousEdit`, `publish`, `externalGuests`. All default to off.
- `limits`: `storageBytes`, `members`. Null means unlimited.
- A name is unique among the untrashed children of one folder. Wikilinks and zip export depend on that.
- A file's bytes are at `ws/<workspaceId>/n/<nodeId>` in blob storage.

## Access

- `Subject` is a union with one member for now: `{ kind: 'user', user, membership }`. Phases 4 and 9 add `guest` and `token`.
- `resolveRole(subject, node)` returns the highest role among grants on the node and its ancestors (one recursive query), or null.
  - The creator of a node gets an `owner` grant.
  - Workspace owners and admins are `owner` on every node in their workspace.
  - Other members have no access until something is granted to them or to all members.
  - Instance admins manage workspaces but get no access to their content.
- `requireNodeRole(event, nodeId, minRole)` loads the node, checks it belongs to the workspace in the URL, and throws 404 or 403.
- `driveAbilities()` in `layers/drive/shared/abilities`, in the same style as `userAbilities()`, working on the resolved role
  so the UI can use the same rules. The API returns `myRole` with every node.

## API

All under `/api/v1`, validated with zod like the existing handlers.

- **Workspaces:** list mine, create, rename, delete (removes rows and every blob under `ws/<id>/`).
- **Members:** list, invite by email, change role, remove. An invite to an unknown email is claimed at first login, only if the email is verified.
- **Nodes:** list children, create folder or file, rename, move, trash, restore, delete for good.
  - Move stays inside one workspace, needs `editor` on the node and on the destination, and refuses a node's own descendant.
  - "Shared with me" lists nodes granted to the caller whose parent they cannot read.
- **Files:** upload and download through NuxtHub blob, after the role check. Uploads count against `limits.storageBytes`.
- **Grants:** list, add, change, remove. Needs `owner`.
- **Instance admin:** set a workspace's limits. This is how a commercial host plugs in its own billing.

A personal workspace is created at first login. An instance setting turns that off for single-company installs.

## UI

- `/w/<workspace>`: file list with breadcrumbs, new folder, new file, upload, rename, move, trash.
- Workspace switcher and a members page.
- Share dialog: add a member or all members with a role.
- Built from Nuxt UI components.

## Exit criteria

- Two members of one workspace share a folder; the second sees its contents with the granted role and nothing else.
- A member of another workspace gets 404 for every node id of the first, on every node route. This is an automated test.
- `resolveRole` tests: inheritance, highest role wins, workspace admin, guest member with one grant, trashed node.
- Upload and download round-trip through S3. An upload over the storage limit is refused, and so is an invite over the member limit.
- Deleting a workspace leaves no rows and no blobs behind.

## Not in this phase

Share links and guests (phase 4), the editor (phase 3), user groups, search, file previews, automatic emptying of the trash.

## Result

Where the code is: `layers/drive/server/db/schema.ts`, `layers/drive/server/utils/` (`access.ts` roles, `nodes.ts`, `workspaces.ts`,
`sharing.ts`, `http.ts` request helpers), 26 handlers under `layers/drive/server/api/v1/`, and the UI under `layers/drive/app/`.
Migration `server/db/migrations/postgresql/0001_drive.sql` drops the unused `file` table.

What changed from the plan above:

- **`Subject` became `DriveAccess`:** `{ user, workspace, membership }`, loaded once per request from the `[workspace]` route segment.
  A non-member gets 404 for the workspace itself, so every node route answers 404 before any node is looked up.
  Roles come from one recursive query over the node's ancestors (`nodeChain`), which also says whether anything above is in the trash.
- **"All members" excludes guests.** A guest member sees only what is granted to them by name, cannot list members and cannot add to the root.
- **Invites have no token.** An invite is an email and a role, claimed at sign-in when the provider says the email is verified.
  Adding an existing account directly also requires its email to be verified; otherwise it becomes an invite. The sign-in handler now
  updates `emailVerified` when a provider verifies an address later, and fires the server hook `auth:signed-in`, which the drive uses
  to claim invites and create the personal workspace. The root app does not import the drive.
- **No `driveAbilities()`.** Checks run on the resolved role with `hasNodeRole(role, min)` (`layers/drive/shared/utils/drive.ts`),
  shared by server and UI. `nuxt-authorization` adds nothing over that here.
- **No "new file" button.** An empty file of no type is not useful; phase 3 adds "New note". Files arrive by upload.
- **Deleting for good needs the trash first and the owner role.** Rows go first, then bytes, so a failure leaves unreachable bytes, never a file without content.
- **Workspace slugs are fixed** after creation; renaming changes the name only.
- **Downloads are `attachment`** except raster images, with `nosniff`, so uploaded HTML or SVG never runs on the app's origin.
- **One migration stream.** drizzle-kit writes one folder for the combined schema, so drive tables are in the root migrations.

Verified:
- `bun test`: 16 tests. The drive ones (`layers/drive/server/utils/drive.test.ts`) run against in-memory PGlite with every migration
  applied: role inheritance, highest grant wins, workspace admins, guests and "all members", trash hiding descendants, 13 node
  operations returning 404 to a member of another workspace, grants refused for outsiders, name conflicts, moving into itself,
  editor and viewer limits, "shared with me", storage limit and release, member limit, invites claimed only when verified,
  owner protections, grants removed with the member, and workspace deletion leaving no rows or bytes.
- Built server against local Postgres 16 with a mock OIDC provider, driven in a browser: personal workspace at first sign-in,
  new folder, upload of two files, move, adding a member, sharing a folder as editor, the member seeing only that folder,
  download, trash and restore (no "delete forever" for an editor), a non-member getting the 404 page.
  By curl: admin list and limits (403 for non-admins), upload over the limit refused (413), deleting a workspace as a
  member refused (403), as owner leaving no rows and no files on disk.

Found while testing:
- The configured rate limit (`security.rateLimiter`, 150 requests per 100 s per IP) covers pages and API calls alike. After 160 API
  calls in a row, both `/api/v1/users/me` and a workspace page answered 429. Every page load and folder change makes several
  API calls, so one busy user can reach it.
  Left unchanged; it is the owner's call (see the phase report).

