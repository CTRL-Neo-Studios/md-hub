import { createHash } from 'node:crypto'
import { createError, useServerHooks } from 'nuxt/server'
import { and, eq, gt, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { User } from '#shared/types/db'
import { nodeRoles, type LinkRole, type NodeRole } from '../../shared/utils/drive'

export type Workspace = typeof schema.workspace.$inferSelect
export type Membership = typeof schema.membership.$inferSelect
export type DriveNode = typeof schema.node.$inferSelect

/** A share link the caller came through: `role` on `nodeId` and below, already capped by the workspace's policies. */
export type LinkScope = { id: string, nodeId: string, role: LinkRole }
/** An API token the member is acting through: never above `maxRole`, and only on `nodeId` and below when set. */
export type TokenScope = { id: string, name: string, maxRole: NodeRole, nodeId: string | null }
/**
 * Who is asking, in which workspace: a member, someone holding a share link (signed in or not), or both; or a member
 * through an API token. Reading goes through this; changing the drive needs a member (`DriveAccess`).
 */
export type Caller = { workspace: Workspace, user?: User, membership?: Membership, link?: LinkScope, token?: TokenScope }
/** A member of the workspace. */
export type DriveAccess = Caller & { user: User, membership: Membership }

/** One node of a chain from the workspace root down to the node asked about. */
export type ChainLink = Pick<DriveNode, 'id' | 'parentId' | 'name' | 'kind' | 'mimeType' | 'size'> & {
	trashed: boolean
	/** The caller's effective role here: the highest of its own grants and everything above it. */
	role: NodeRole | null
}

export const driveError = (statusCode: 400 | 401 | 403 | 404 | 409 | 413 | 429, statusMessage: string) => createError({ statusCode, statusMessage })
// Nodes the caller cannot see answer exactly like nodes that do not exist.
export const notFound = () => driveError(404, 'Not found')

const rankOf = (role: NodeRole) => nodeRoles.indexOf(role) + 1

/** postgres-js returns rows as an array, PGlite as `{ rows }`. */
export const rowsOf = <T>(result: unknown) => (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[]

/** Unique-constraint violation, through drizzle's error wrapper. */
export const isUniqueViolation = (error: unknown) => {
	const e = error as { code?: string, cause?: { code?: string } }
	return e?.code === '23505' || e?.cause?.code === '23505'
}

export const isWorkspaceAdmin = (a: Caller) => a.membership?.role === 'owner' || a.membership?.role === 'admin'

/** The workspace with this slug (or `{ id }`), if the user is a member of it; 404 otherwise. */
export async function loadDriveAccess(user: User, workspace: string | { id: string }): Promise<DriveAccess> {
	const [row] = await db.select({ workspace: schema.workspace, membership: schema.membership })
		.from(schema.workspace)
		.innerJoin(schema.membership, and(eq(schema.membership.workspaceId, schema.workspace.id), eq(schema.membership.userId, user.id)))
		.where(typeof workspace === 'string' ? eq(schema.workspace.slug, workspace) : eq(schema.workspace.id, workspace.id))
	if (!row) throw notFound()
	return { user, ...row }
}

/** Open rooms of the workspace re-check access: called after anything that can change who may do what in it. */
export async function accessChanged(workspaceId: string) {
	await useServerHooks().callHook('drive:access:changed', { workspaceId })
}

const linkTokenPattern = /^[\w-]{43}$/
export const hashLinkToken = (token: string) => createHash('sha256').update(token).digest('base64url')

/**
 * The caller a share link makes: whoever holds it, with the link's role on its node and below, plus their own access
 * if they are a member. Visitors without an account get `viewer` at most unless the workspace allows anonymous editing.
 * Null when the link is unknown, revoked or expired, or share links are off in its workspace.
 */
export async function resolveLink(token: string, user?: User): Promise<Caller | null> {
	if (!linkTokenPattern.test(token)) return null
	const [row] = await db.select({ link: schema.linkShare, workspace: schema.workspace })
		.from(schema.linkShare)
		.innerJoin(schema.node, eq(schema.node.id, schema.linkShare.nodeId))
		.innerJoin(schema.workspace, eq(schema.workspace.id, schema.node.workspaceId))
		.where(and(
			eq(schema.linkShare.tokenHash, hashLinkToken(token)),
			isNull(schema.linkShare.revokedAt),
			or(isNull(schema.linkShare.expiresAt), gt(schema.linkShare.expiresAt, sql`now()`)),
		))
	if (!row?.workspace.policies.guestLinks) return null
	const { link, workspace } = row
	const [membership] = user
		? await db.select().from(schema.membership).where(and(eq(schema.membership.workspaceId, workspace.id), eq(schema.membership.userId, user.id)))
		: []
	const role = user || workspace.policies.anonymousEdit ? link.role : 'viewer'
	return { workspace, user, membership, link: { id: link.id, nodeId: link.nodeId, role } }
}

export const rankSql = sql`max(case g."role" when 'viewer' then 1 when 'commenter' then 2 when 'editor' then 3 when 'owner' then 4 end)`
/** Grants that apply to the caller. "All members" excludes guests; someone who only holds a link has none. */
export const grantsForSql = (a: Caller) => !a.membership
	? sql`false`
	: sql`((g."subjectType" = 'member' and g."userId" = ${a.membership.userId})${a.membership.role === 'guest' ? sql`` : sql` or g."subjectType" = 'all_members'`})`
/** The caller's own rank on the node `id` (a column): its grants there, and its link if the link is on that node. */
export const ownRankSql = (a: Caller, id: SQL) => sql`greatest(
	coalesce((select ${rankSql} from "grant" g where g."nodeId" = ${id} and ${grantsForSql(a)}), 0),
	${a.link ? sql`case when ${id} = ${a.link.nodeId} then ${rankOf(a.link.role)}::int else 0 end` : sql`0`}
)`
export const roleOfRank = (rank: number) => (rank > 0 ? nodeRoles[rank - 1]! : null)
export const baseRank = (a: Caller) => (isWorkspaceAdmin(a) ? nodeRoles.length : 0)
/** The highest rank the caller may use: a token's `maxRole`, no limit otherwise. */
export const rankCap = (a: Caller) => (a.token ? rankOf(a.token.maxRole) : nodeRoles.length)

/**
 * The node and its ancestors, root first, with the caller's role on each. Empty if the node is not in this workspace.
 * This decides access for every surface (plans/README.md, invariant 4).
 */
export async function nodeChain(a: Caller, nodeId: string): Promise<ChainLink[]> {
	const rows = rowsOf<Omit<ChainLink, 'role'> & { rank: number | null }>(await db.execute(sql`
		with recursive chain as (
			select "id", "parentId", "name", "kind", "mimeType", "size", "trashedAt" is not null as trashed, 0 as depth
			from "node" where "id" = ${nodeId} and "workspaceId" = ${a.workspace.id}
			union all
			select n."id", n."parentId", n."name", n."kind", n."mimeType", n."size", n."trashedAt" is not null, c.depth + 1
			from "node" n join chain c on n."id" = c."parentId"
		)
		select c.*, ${ownRankSql(a, sql`c."id"`)} as rank
		from chain c order by c.depth desc
	`))
	let rank = baseRank(a)
	// A subtree token sees nothing above its node.
	let inScope = !a.token?.nodeId
	return rows.map(({ rank: own, ...link }) => {
		rank = Math.max(rank, Number(own ?? 0))
		if (link.id === a.token?.nodeId) inScope = true
		return { ...link, size: Number(link.size), role: inScope ? roleOfRank(Math.min(rank, rankCap(a))) : null }
	})
}

/** The caller's own rank on each node (grants and link set there, not inherited). */
export async function directRoles(a: Caller, nodeIds: string[]): Promise<Map<string, number>> {
	if (!nodeIds.length) return new Map()
	const rows = rowsOf<{ nodeId: string, rank: number }>(await db.execute(sql`
		select n."id" as "nodeId", ${ownRankSql(a, sql`n."id"`)} as rank from "node" n
		where n."id" in (${sql.join(nodeIds.map(id => sql`${id}`), sql`, `)})
	`))
	return new Map(rows.map(r => [r.nodeId, Number(r.rank)]))
}

/**
 * Nodes with the caller's role on each, given the role inherited from their common parent (null at the root).
 * A parent with a role is inside a subtree token's scope (`nodeChain`); at the root only the token's own node is.
 */
export async function withRoles<T extends { id: string }>(a: Caller, nodes: T[], inherited: NodeRole | null) {
	const scoped = a.token?.nodeId && !inherited ? nodes.filter(n => n.id === a.token!.nodeId) : nodes
	const direct = await directRoles(a, scoped.map(n => n.id))
	const base = Math.max(baseRank(a), inherited ? nodeRoles.indexOf(inherited) + 1 : 0)
	return scoped
		.map(n => ({ ...n, myRole: roleOfRank(Math.min(Math.max(base, direct.get(n.id) ?? 0), rankCap(a))) }))
		.filter((n): n is T & { myRole: NodeRole } => n.myRole !== null)
}

/**
 * The node, if the caller holds at least `min` on it. 404 when it is missing, in another workspace, invisible to the
 * caller or in the trash (unless `trash: 'include'`); 403 when visible with too low a role.
 */
export async function requireNodeRole(a: Caller, nodeId: string, min: NodeRole, opts: { trash?: 'include' } = {}) {
	const chain = await nodeChain(a, nodeId)
	const node = chain.at(-1)
	if (!node?.role) throw notFound()
	if (opts.trash !== 'include' && chain.some(l => l.trashed)) throw notFound()
	if (rankOf(node.role) < rankOf(min)) throw driveError(403, `Needs ${min} access`)
	return { node, role: node.role, chain }
}

/** Where new nodes may go: a folder the caller can edit, or the root for anyone but guests. */
export async function requireDestination(a: DriveAccess, parentId: string | null) {
	if (parentId === null) {
		if (a.membership.role === 'guest') throw driveError(403, 'Guests cannot add to the workspace root')
		if (a.token?.nodeId) throw driveError(403, 'This token is limited to one folder')
		return { chain: [] as ChainLink[] }
	}
	const { node, chain } = await requireNodeRole(a, parentId, 'editor')
	if (node.kind !== 'folder') throw driveError(400, 'Not a folder')
	return { chain }
}

export const nodeBlobKey = (workspaceId: string, nodeId: string) => `ws/${workspaceId}/n/${nodeId}`
// Not below the file's own key: on local disk a key cannot be both a file and a folder.
export const versionBlobKey = (workspaceId: string, nodeId: string, versionId: string) => `ws/${workspaceId}/v/${nodeId}/${versionId}`

