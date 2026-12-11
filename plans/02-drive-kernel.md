# Phase 2: Drive kernel

**Depends on:** phase 1.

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
