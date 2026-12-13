import { randomBytes } from 'node:crypto'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { LinkRole, LinkView, NodeRole } from '../../shared/utils/drive'
import { accessChanged, driveError, hashLinkToken, requireNodeRole, type DriveAccess } from './access'

/** Grants set on this node itself (access inherited from folders above is not listed). Needs owner. */
export async function listGrants(a: DriveAccess, nodeId: string) {
	await requireNodeRole(a, nodeId, 'owner')
	return db.select({
		id: schema.grant.id, subjectType: schema.grant.subjectType, role: schema.grant.role,
		userId: schema.grant.userId, username: schema.user.username, email: schema.user.email, avatarUrl: schema.user.avatarUrl,
	})
		.from(schema.grant)
		.leftJoin(schema.user, eq(schema.user.id, schema.grant.userId))
		.where(eq(schema.grant.nodeId, nodeId))
		.orderBy(asc(schema.grant.subjectType), asc(schema.user.username))
}

/** Gives a member, or all members, a role on the node; replaces the role they had there. Needs owner. */
export async function setGrant(a: DriveAccess, nodeId: string, input: { subjectType: 'member' | 'all_members', userId?: string, role: NodeRole }) {
	await requireNodeRole(a, nodeId, 'owner')
	const userId = input.subjectType === 'member' ? input.userId : undefined
	if (input.subjectType === 'member') {
		if (!userId) throw driveError(400, 'Missing userId')
		// Grants never reach outside the workspace (plans/README.md, invariant 3).
		const [member] = await db.select().from(schema.membership)
			.where(and(eq(schema.membership.workspaceId, a.workspace.id), eq(schema.membership.userId, userId)))
		if (!member) throw driveError(400, 'Not a member of this workspace')
	}
	const grant = await db.transaction(async (tx) => {
		const match = and(
			eq(schema.grant.nodeId, nodeId),
			eq(schema.grant.subjectType, input.subjectType),
			userId ? eq(schema.grant.userId, userId) : undefined,
		)
		const [updated] = await tx.update(schema.grant).set({ role: input.role }).where(match).returning()
		if (updated) return updated
		const [created] = await tx.insert(schema.grant)
			.values({ nodeId, subjectType: input.subjectType, userId: userId ?? null, role: input.role, createdBy: a.user.id })
			.returning()
		return created!
	})
	await accessChanged(a.workspace.id)
	return grant
}

export async function removeGrant(a: DriveAccess, nodeId: string, grantId: string) {
	await requireNodeRole(a, nodeId, 'owner')
	const rows = await db.delete(schema.grant).where(and(eq(schema.grant.id, grantId), eq(schema.grant.nodeId, nodeId))).returning()
	if (!rows.length) throw driveError(404, 'No such grant')
	await accessChanged(a.workspace.id)
}

// --- share links ---------------------------------------------------------------------------------

/** Links on this node that are not revoked (expired ones included, so they can be revoked too). Needs owner. */
export async function listLinks(a: DriveAccess, nodeId: string): Promise<LinkView[]> {
	await requireNodeRole(a, nodeId, 'owner')
	const rows = await db.select({
		id: schema.linkShare.id, role: schema.linkShare.role, expiresAt: schema.linkShare.expiresAt,
		createdAt: schema.linkShare.createdAt, createdBy: schema.user.username,
	})
		.from(schema.linkShare)
		.leftJoin(schema.user, eq(schema.user.id, schema.linkShare.createdBy))
		.where(and(eq(schema.linkShare.nodeId, nodeId), isNull(schema.linkShare.revokedAt)))
		.orderBy(asc(schema.linkShare.createdAt))
	return rows.map(l => ({ ...l, expiresAt: l.expiresAt?.toISOString() ?? null, createdAt: l.createdAt.toISOString() }))
}

/** A new link; the token is returned only here. Needs owner, and share links on in the workspace. */
export async function createLink(a: DriveAccess, nodeId: string, input: { role: LinkRole, expiresAt?: Date | null }) {
	await requireNodeRole(a, nodeId, 'owner')
	if (!a.workspace.policies.guestLinks) throw driveError(403, 'Share links are off in this workspace')
	if (input.expiresAt && input.expiresAt <= new Date()) throw driveError(400, 'The expiry must be in the future')
	const token = randomBytes(32).toString('base64url')
	const [link] = await db.insert(schema.linkShare)
		.values({ nodeId, tokenHash: hashLinkToken(token), role: input.role, expiresAt: input.expiresAt ?? null, createdBy: a.user.id })
		.returning()
	return { id: link!.id, role: link!.role, expiresAt: link!.expiresAt, token }
}

/** The link stops working, and open sessions through it end. Needs owner. */
export async function revokeLink(a: DriveAccess, nodeId: string, linkId: string) {
	await requireNodeRole(a, nodeId, 'owner')
	const rows = await db.update(schema.linkShare).set({ revokedAt: new Date() })
		.where(and(eq(schema.linkShare.id, linkId), eq(schema.linkShare.nodeId, nodeId), isNull(schema.linkShare.revokedAt)))
		.returning({ id: schema.linkShare.id })
	if (!rows.length) throw driveError(404, 'No such link')
	await accessChanged(a.workspace.id)
}
