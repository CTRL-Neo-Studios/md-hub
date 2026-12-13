/** Roles on a node, lowest first. A role includes every role before it. */
export const nodeRoles = ['viewer', 'commenter', 'editor', 'owner'] as const
export type NodeRole = typeof nodeRoles[number]

export const workspaceRoles = ['owner', 'admin', 'member', 'guest'] as const
export type WorkspaceRole = typeof workspaceRoles[number]

/** All off by default; phases 4 and 7 use them. */
export type WorkspacePolicies = { guestLinks?: boolean, anonymousEdit?: boolean, publish?: boolean, externalGuests?: boolean }

/** Roles a share link can give. */
export const linkRoles = ['viewer', 'commenter', 'editor'] as const
export type LinkRole = typeof linkRoles[number]

/** Colours people show in, in an open note. */
export const personColors = ['#e5484d', '#f76b15', '#ffc53d', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'] as const
export const colorOf = (id: string) => personColors[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % personColors.length]!

/** Who a visitor without an account is, kept in their session cookie. */
export type GuestIdentity = { id: string, name: string, color: string }

/** A share link as its node's owners see it. The token itself is shown only once, when the link is created. */
export type LinkView = { id: string, role: LinkRole, expiresAt: string | null, createdAt: string, createdBy: string | null }

/** Set by the instance admin. Missing or null means unlimited. */
export type WorkspaceLimits = { storageBytes?: number | null, members?: number | null }

export const hasNodeRole = (role: NodeRole | null | undefined, min: NodeRole) =>
	role != null && nodeRoles.indexOf(role) >= nodeRoles.indexOf(min)

/** Lowercase letters, digits and inner hyphens, 3 to 40 characters. */
export const workspaceSlugPattern = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

/** A node as the API returns it. */
export type DriveItem = {
	id: string
	parentId: string | null
	kind: 'folder' | 'file'
	name: string
	mimeType: string | null
	size: number
	updatedAt: string
	trashedAt?: string | null
	myRole: NodeRole
}

export const nodeRoleLabels: Record<NodeRole, string> = { viewer: 'Viewer', commenter: 'Commenter', editor: 'Editor', owner: 'Owner' }
export const workspaceRoleLabels: Record<WorkspaceRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', guest: 'Guest' }

export type WorkspaceView = {
	id: string
	slug: string
	name: string
	personal: boolean
	policies: WorkspacePolicies
	limits: WorkspaceLimits
	storageBytes: number
	myRole: WorkspaceRole
}

/** Who wrote a comment or made a version: an account (`user`) or a visitor without one (`guest`). */
export type Author = { kind: 'user' | 'guest', id: string, name: string }
export type CommentView = { id: string, author: Author, body: string, createdAt: string, editedAt: string | null }
/** A comment thread as the API returns it, its comments oldest first. `anchor` is the app's own JSON. */
export type ThreadView = {
	id: string
	anchor: unknown
	quote: string
	author: Author
	resolvedAt: string | null
	resolvedBy: string | null
	createdAt: string
	comments: CommentView[]
}

/** `auto` while editing, `named` on request, `restore` the text just before a restore, `publish` (phase 7). */
export const versionKinds = ['auto', 'named', 'restore', 'publish'] as const
export type VersionKind = typeof versionKinds[number]
export type VersionView = { id: string, kind: VersionKind, label: string | null, size: number, author: Author | null, createdAt: string }

/** A published page as its node's members see it. `changed`: the content differs from what the page shows. */
export type PublicationView = { path: string, publishedAt: string, publishedBy: string | null, changed: boolean }

/** What opening a share link shows: the shared node and the workspace it is in. */
export type SharedView = { workspaceName: string, node: DriveItem & { workspaceId: string } }

export type MembersView = {
	members: { userId: string, username: string, email: string, avatarUrl: string | null, role: WorkspaceRole }[]
	/** Only for workspace owners and admins. */
	invites: { id: string, email: string, role: WorkspaceRole }[]
}
