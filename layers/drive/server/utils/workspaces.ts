import { and, asc, count, eq, sql } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { User } from '#shared/types/db'
import { workspaceSlugPattern, type WorkspaceLimits, type WorkspacePolicies, type WorkspaceRole } from '../../shared/utils/drive'
import { accessChanged, driveError, isUniqueViolation, isWorkspaceAdmin, type DriveAccess } from './access'
import { useBlob } from './blob'

// API tokens work on nodes; running the workspace (settings, members, deleting it) takes a signed-in member.
const requireSession = (a: DriveAccess) => {
	if (a.token) throw driveError(403, 'API tokens cannot manage the workspace')
}
const requireAdmin = (a: DriveAccess) => {
	requireSession(a)
	if (!isWorkspaceAdmin(a)) throw driveError(403, 'Only workspace owners and admins can do this')
}

export function listMyWorkspaces(user: User) {
	return db.select({
		id: schema.workspace.id, slug: schema.workspace.slug, name: schema.workspace.name,
		personal: schema.workspace.personal, myRole: schema.membership.role,
	})
		.from(schema.workspace)
		.innerJoin(schema.membership, eq(schema.membership.workspaceId, schema.workspace.id))
		.where(eq(schema.membership.userId, user.id))
		.orderBy(asc(schema.workspace.name))
}

const slugify = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)

/** Creates a workspace owned by `user`. Without a slug, one is made from the name, with a suffix if taken. */
export async function createWorkspace(user: User, input: { name: string, slug?: string, personal?: boolean }) {
	const name = input.name.trim()
	if (!name || name.length > 100) throw driveError(400, 'Invalid name')
	if (input.slug !== undefined && !workspaceSlugPattern.test(input.slug)) throw driveError(400, 'Invalid address')
	const base = slugify(name).padEnd(3, '0')
	for (let attempt = 0; attempt < 5; attempt++) {
		const slug = input.slug ?? (attempt ? `${base}-${Math.random().toString(36).slice(2, 6)}` : base)
		try {
			return await db.transaction(async (tx) => {
				const [workspace] = await tx.insert(schema.workspace).values({ slug, name, personal: input.personal ?? false }).returning()
				await tx.insert(schema.membership).values({ workspaceId: workspace!.id, userId: user.id, role: 'owner' })
				return workspace!
			})
		} catch (error) {
			if (!isUniqueViolation(error)) throw error
			if (input.slug !== undefined) throw driveError(409, 'That address is taken')
		}
	}
	throw driveError(409, 'Could not find a free address')
}

export async function renameWorkspace(a: DriveAccess, name: string) {
	requireAdmin(a)
	const trimmed = name.trim()
	if (!trimmed || trimmed.length > 100) throw driveError(400, 'Invalid name')
	const [workspace] = await db.update(schema.workspace).set({ name: trimmed }).where(eq(schema.workspace.id, a.workspace.id)).returning()
	return workspace!
}

/** Turns policies on or off; the ones not named keep their value. Open rooms re-check access. */
export async function setWorkspacePolicies(a: DriveAccess, policies: WorkspacePolicies) {
	requireAdmin(a)
	const [workspace] = await db.update(schema.workspace).set({ policies: sql`${schema.workspace.policies} || ${JSON.stringify(policies)}::jsonb` })
		.where(eq(schema.workspace.id, a.workspace.id)).returning()
	await accessChanged(a.workspace.id)
	return workspace!
}

/** Deletes the workspace's rows, then every stored file under its prefix. Owners only. */
export async function deleteWorkspace(a: DriveAccess) {
	requireSession(a)
	if (a.membership.role !== 'owner') throw driveError(403, 'Only workspace owners can delete it')
	await db.delete(schema.workspace).where(eq(schema.workspace.id, a.workspace.id))
	const blob = useBlob()
	let cursor: string | undefined
	do {
		const page = await blob.list({ prefix: `ws/${a.workspace.id}/`, cursor })
		if (page.blobs.length) await blob.del(page.blobs.map(b => b.pathname))
		cursor = page.hasMore ? page.cursor : undefined
	} while (cursor)
	await accessChanged(a.workspace.id)
}

// --- members -------------------------------------------------------------------------------------

export async function listMembers(a: DriveAccess) {
	if (a.membership.role === 'guest') throw driveError(403, 'Guests cannot see the member list')
	const members = await db.select({
		userId: schema.user.id, username: schema.user.username, email: schema.user.email,
		avatarUrl: schema.user.avatarUrl, role: schema.membership.role,
	})
		.from(schema.membership)
		.innerJoin(schema.user, eq(schema.user.id, schema.membership.userId))
		.where(eq(schema.membership.workspaceId, a.workspace.id))
		.orderBy(asc(schema.user.username))
	const invites = isWorkspaceAdmin(a)
		? await db.select({ id: schema.invite.id, email: schema.invite.email, role: schema.invite.role })
			.from(schema.invite).where(eq(schema.invite.workspaceId, a.workspace.id)).orderBy(asc(schema.invite.email))
		: []
	return { members, invites }
}

/** Only owners hand out or take away ownership; admins manage everyone else. Guests need the `externalGuests` policy. */
function requireCanAssign(a: DriveAccess, role: WorkspaceRole) {
	requireAdmin(a)
	if (role === 'owner' && a.membership.role !== 'owner') throw driveError(403, 'Only owners can make owners')
	if (role === 'guest' && !a.workspace.policies.externalGuests) throw driveError(403, 'Guests are off in this workspace')
}

async function requireMemberRoom(workspaceId: string, limits: WorkspaceLimits) {
	if (limits.members == null) return
	const [members] = await db.select({ n: count() }).from(schema.membership).where(eq(schema.membership.workspaceId, workspaceId))
	const [invites] = await db.select({ n: count() }).from(schema.invite).where(eq(schema.invite.workspaceId, workspaceId))
	if (members!.n + invites!.n >= limits.members) throw driveError(413, 'Member limit reached')
}

/**
 * Adds the account with this email, if the sign-in provider verified it; otherwise records an invitation that the
 * owner of the address claims when they sign in with it verified.
 */
export async function addMember(a: DriveAccess, email: string, role: WorkspaceRole) {
	requireCanAssign(a, role)
	const address = email.trim()
	await requireMemberRoom(a.workspace.id, a.workspace.limits)
	const [account] = await db.select().from(schema.user).where(eq(schema.user.email, address))
	try {
		if (account?.emailVerified) {
			await db.insert(schema.membership).values({ workspaceId: a.workspace.id, userId: account.id, role })
			return { added: 'member' as const }
		}
		await db.insert(schema.invite).values({ workspaceId: a.workspace.id, email: address, role, invitedBy: a.user.id })
		return { added: 'invite' as const }
	} catch (error) {
		if (isUniqueViolation(error)) throw driveError(409, 'Already a member or invited')
		throw error
	}
}

async function targetMembership(a: DriveAccess, userId: string) {
	const [target] = await db.select().from(schema.membership)
		.where(and(eq(schema.membership.workspaceId, a.workspace.id), eq(schema.membership.userId, userId)))
	if (!target) throw driveError(404, 'Not a member')
	return target
}

async function requireAnotherOwner(a: DriveAccess) {
	const [owners] = await db.select({ n: count() }).from(schema.membership)
		.where(and(eq(schema.membership.workspaceId, a.workspace.id), eq(schema.membership.role, 'owner')))
	if (owners!.n < 2) throw driveError(409, 'A workspace needs at least one owner')
}

export async function changeMemberRole(a: DriveAccess, userId: string, role: WorkspaceRole) {
	requireCanAssign(a, role)
	const target = await targetMembership(a, userId)
	if (target.role === 'owner') {
		if (a.membership.role !== 'owner') throw driveError(403, 'Only owners can change an owner')
		if (role !== 'owner') await requireAnotherOwner(a)
	}
	await db.update(schema.membership).set({ role })
		.where(and(eq(schema.membership.workspaceId, a.workspace.id), eq(schema.membership.userId, userId)))
	await accessChanged(a.workspace.id)
}

/** Removes a member (or lets one leave), with their grants in this workspace. */
export async function removeMember(a: DriveAccess, userId: string) {
	requireSession(a)
	const target = await targetMembership(a, userId)
	if (userId !== a.user.id) {
		requireAdmin(a)
		if (target.role === 'owner' && a.membership.role !== 'owner') throw driveError(403, 'Only owners can remove an owner')
	}
	if (target.role === 'owner') await requireAnotherOwner(a)
	await db.transaction(async (tx) => {
		await tx.execute(sql`delete from "grant" g using "node" n
			where g."nodeId" = n."id" and n."workspaceId" = ${a.workspace.id} and g."userId" = ${userId}`)
		await tx.delete(schema.membership)
			.where(and(eq(schema.membership.workspaceId, a.workspace.id), eq(schema.membership.userId, userId)))
	})
	await accessChanged(a.workspace.id)
}

export async function cancelInvite(a: DriveAccess, inviteId: string) {
	requireAdmin(a)
	const rows = await db.delete(schema.invite)
		.where(and(eq(schema.invite.workspaceId, a.workspace.id), eq(schema.invite.id, inviteId))).returning()
	if (!rows.length) throw driveError(404, 'No such invitation')
}

/** Turns invitations for this user's address into memberships. Only for an address the provider verified. */
export async function claimInvites(user: User) {
	if (!user.emailVerified) return
	await db.transaction(async (tx) => {
		const invites = await tx.delete(schema.invite).where(eq(schema.invite.email, user.email)).returning()
		if (invites.length) {
			await tx.insert(schema.membership)
				.values(invites.map(i => ({ workspaceId: i.workspaceId, userId: user.id, role: i.role })))
				.onConflictDoNothing()
		}
	})
}

// --- instance admin ------------------------------------------------------------------------------

export function listAllWorkspaces() {
	return db.select({
		id: schema.workspace.id, slug: schema.workspace.slug, name: schema.workspace.name, personal: schema.workspace.personal,
		storageBytes: schema.workspace.storageBytes, limits: schema.workspace.limits,
		members: sql<number>`(select count(*)::int from "membership" m where m."workspaceId" = ${schema.workspace.id})`,
	}).from(schema.workspace).orderBy(asc(schema.workspace.slug))
}

export async function setWorkspaceLimits(workspaceId: string, limits: WorkspaceLimits) {
	const [workspace] = await db.update(schema.workspace).set({ limits }).where(eq(schema.workspace.id, workspaceId)).returning()
	if (!workspace) throw driveError(404, 'No such workspace')
	return workspace
}
