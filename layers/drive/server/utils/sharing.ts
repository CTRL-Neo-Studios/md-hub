import { and, asc, eq } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { NodeRole } from '../../shared/utils/drive'
import { driveError, requireNodeRole, type DriveAccess } from './access'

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
	return db.transaction(async (tx) => {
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
}

export async function removeGrant(a: DriveAccess, nodeId: string, grantId: string) {
	await requireNodeRole(a, nodeId, 'owner')
	const rows = await db.delete(schema.grant).where(and(eq(schema.grant.id, grantId), eq(schema.grant.nodeId, nodeId))).returning()
	if (!rows.length) throw driveError(404, 'No such grant')
}
