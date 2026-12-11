# Phase 4: Share links and guests

**Depends on:** phase 3.

## Goal

Share a node by link, let people outside the workspace in as guests, and keep that safe on a public instance.

## Build (in `layers/drive`)

### Share links

- Table `link_share`: `id`, `nodeId`, `tokenHash`, `role` (`viewer`, `commenter`, `editor`), `expiresAt`, `createdBy`, `revokedAt`.
  Only a hash of the token is stored.
- Route `/s/<token>` opens the node. A link on a folder covers its descendants.
- Creating and revoking links needs `owner` on the node and the workspace policy `guestLinks`.

### Guest subject

- `Subject` gains `{ kind: 'guest', link, identity }`. `resolveRole` returns the link's role for the link's node and its descendants.
- **Identity:** a random id, display name and colour kept in the sealed session cookie. A signed-in non-member who opens a link
  is a guest who shows their account name; no membership is created.
- **Policy `anonymousEdit`** (ships off):
  - off: a link gives anonymous visitors `viewer` at most. Commenting or editing through a link needs a signed-in account.
  - on: the link's role applies without an account.
- Abilities that guests can pass use `allowGuest`.
- The room server accepts a link token as the Hocuspocus token and resolves the same subject.

### Guest members

- With policy `externalGuests`, an outsider can be invited by email as a member with role `guest`.
- A guest member sees only what is granted to them ("Shared with me") and not the member list.

### Abuse limits

- Per connection: a cap on messages per second and on the size of one update. Per room: a cap on document size. Over the cap, close the connection.
- Guests cannot upload files.
- HTTP routes for links go through the existing `nuxt-security` rate limiter.

### UI

- Share dialog gains a "Link" section: role, expiry, copy, revoke.
- Workspace settings gain the four policy switches.
- Guests see a name prompt on first visit and a "sign in" option.

## Exit criteria

- Automated matrix: `anonymousEdit` on or off, by caller (anonymous, signed-in non-member, member), by link role, gives the expected role.
- With the policy on, an anonymous guest edits a note and appears with their chosen name and colour.
- Revoking a link ends guest sessions on its notes and the URL stops working.
- A link created in one workspace gives nothing on a node of another workspace.
- An update over the size cap is refused and the connection closed.
- With `guestLinks` off, link creation is refused and existing links stop working.

## Not in this phase

Link passwords, per-link view counts, email notifications, user groups.
