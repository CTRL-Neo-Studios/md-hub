/** Roles on a node, lowest first. A role includes every role before it. */
export const nodeRoles = ['viewer', 'commenter', 'editor', 'owner'] as const
export type NodeRole = typeof nodeRoles[number]

export const workspaceRoles = ['owner', 'admin', 'member', 'guest'] as const
export type WorkspaceRole = typeof workspaceRoles[number]

/** All off by default; phases 4 and 7 use them. */
export type WorkspacePolicies = { guestLinks?: boolean, anonymousEdit?: boolean, publish?: boolean, externalGuests?: boolean }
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

export type MembersView = {
	members: { userId: string, username: string, email: string, avatarUrl: string | null, role: WorkspaceRole }[]
	/** Only for workspace owners and admins. */
	invites: { id: string, email: string, role: WorkspaceRole }[]
}
