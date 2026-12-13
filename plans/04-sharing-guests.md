# Phase 4: Share links and guests

**Depends on:** phase 3.

**Status:** done 2026-12-12 (see "Result").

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

## Result

Where the code is: `layers/drive/server/utils/access.ts` (`Caller`, `resolveLink`, `ownRankSql`), `sharing.ts` (links),
`workspaces.ts` (`setWorkspacePolicies`), `rooms.ts` (link tokens, `roomLimits`), table `link_share` (migration `0003_links.sql`);
routes under `/api/v1/links/<token>/` and `/api/v1/workspaces/<slug>/nodes/<id>/links`, `POST /api/v1/guest`; pages
`/s/<token>[/<folderId>]` (drive) and `/s/<token>/n/<nodeId>` (md), layout `shared`.

What changed from the plan above:

- **No `Subject` type or `allowGuest`.** The drive never used `nuxt-authorization` abilities. The caller became `Caller`
  (`workspace`, and any of `user`, `membership`, `link`): reading takes a `Caller`, changing the drive still takes a member
  (`DriveAccess`). `nodeChain` stays the one place that decides a role; a link adds its role on its own node, and that role
  flows down like a grant. Someone who is both a member and holds a link gets the higher of the two.
- **Holding a link gives reading and the room, nothing else.** People who only hold a link cannot upload, create, rename,
  move, share or delete, whatever the link's role. Guest members (invited by email) can upload as before.
- **Links live in the URL.** Every request through a link carries its token (`/api/v1/links/<token>/…`, the Hocuspocus token),
  so nothing about links is kept in the session. Only the guest's name and colour are (`session.guest`).
- **The name prompt shows only where presence matters:** opening a note. A folder link lists its contents without asking.
- **The token is shown once.** Only its hash is stored, so the share dialog shows a new link right after creating it (and copies
  it), then lists links by role and expiry with a revoke button.
- **Expiry is checked on each request and each (re)authentication.** An open session through a link that expires keeps
  running until the room re-authenticates. Revoking, switching links off and changing `anonymousEdit` close the workspace's
  rooms at once, like any access change.
- **The `publish` switch is not in Settings yet:** it does nothing before phase 7.
- **Abuse caps** (`roomLimits` in `rooms.ts`): 1 MiB per message and 100 messages per second per connection, 16 MiB per
  document. The room size is an upper bound kept in memory (size when loaded or stored, plus every change since). A writer's
  next message after the document passes it closes the connection, so one message can overshoot. The provider reconnects
  and is closed again for as long as it has the refused change. Members are capped too.
- **Sign in from a link comes back to it:** `GET /api/v1/auth/oidc?redirect=<path>` keeps a local path in a short-lived cookie.

Verified:
- `bun test` (31 tests). `drive.test.ts`: the matrix of `anonymousEdit` on and off, by caller (anonymous, signed-in
  outsider, member) and by link role, on a file below the linked folder; a member keeps a higher own role; a link reaches
  no sibling, no node of another workspace, and lists only files below it; revoked, expired and switched-off links stop;
  creating a link needs owner and `guestLinks`; adding a guest needs `externalGuests`. `rooms.test.ts`: an anonymous guest
  edits through an editor link, drops to read-only when `anonymousEdit` is switched off while connected, and is shut out
  when the link is revoked; a link opens no room in another workspace; a message over the size cap is refused and closes
  its connection; a writer is closed once the document passes the room cap.
- Built server against local Postgres with a mock OIDC provider, in a browser: the Settings switches; creating and copying a
  link in the share dialog; an anonymous visitor picks a name and colour, edits, and the owner sees the text and the
  visitor's avatar in that colour; revoking shows the visitor "You no longer have access" and the URL then answers "This link
  does not work"; a folder link lists its note, which opens view-only; switching links off closes the open note, stops the
  link and refuses new links; with `anonymousEdit` off an editor link is view-only until the visitor signs in, after which
  they are back on the note, editing under their account name, without becoming a member.

Found and fixed while testing:
- **Every anonymous page view rendered the app about 40 times on the server.** `useAuthSession().refresh()` forwarded the
  page's `accept: text/html` to `/api/v1/users/me`; its 403 for a visitor without a session became a server-rendered error page,
  which ran the session plugin again. It stopped only when the rate limit ran out, so anonymous pages (share links included)
  answered 429. It matches the loop of about 40 renders seen in phase 3. `refresh()` now skips the call without a session and forwards
  only the cookie.
- **API calls made while rendering on the server all shared one rate-limit bucket** (they have no client address), so
  about 150 of them per 100 seconds across all visitors would have failed with 429. They are exempt now
  (`security.rateLimiter.whiteList: ['']` in `nuxt.config.ts`); the page request that makes them is still counted per address.
- The rate limit is per address for the whole site, not per route: nuxt-security keys it by address and matched route rule,
  and the app has no per-route rules. That was reported wrongly in phase 3.
