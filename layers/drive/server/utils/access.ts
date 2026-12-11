import { createError } from 'nuxt/server'
import { and, eq, sql } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { User } from '#shared/types/db'
import { nodeRoles, type NodeRole } from '../../shared/utils/drive'

export type Workspace = typeof schema.workspace.$inferSelect
export type Membership = typeof schema.membership.$inferSelect
export type DriveNode = typeof schema.node.$inferSelect

/** Who is asking, in which workspace. Phase 4 adds link guests, phase 9 API tokens. */
export type DriveAccess = { user: User, workspace: Workspace, membership: Membership }

/** One node of a chain from the workspace root down to the node asked about. */
export type ChainLink = Pick<DriveNode, 'id' | 'parentId' | 'name' | 'kind' | 'mimeType' | 'size'> & {
	trashed: boolean
	/** The caller's effective role here: the highest of its own grants and everything above it. */
	role: NodeRole | null
}

export const driveError = (statusCode: 400 | 403 | 404 | 409 | 413, statusMessage: string) => createError({ statusCode, statusMessage })
// Nodes the caller cannot see answer exactly like nodes that do not exist.
export const notFound = () => driveError(404, 'Not found')

/** postgres-js returns rows as an array, PGlite as `{ rows }`. */
export const rowsOf = <T>(result: unknown) => (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[]

/** Unique-constraint violation, through drizzle's error wrapper. */
export const isUniqueViolation = (error: unknown) => {
	const e = error as { code?: string, cause?: { code?: string } }
	return e?.code === '23505' || e?.cause?.code === '23505'
}

export const isWorkspaceAdmin = (a: DriveAccess) => a.membership.role === 'owner' || a.membership.role === 'admin'

/** The workspace with this slug, if the user is a member of it; 404 otherwise. */
export async function loadDriveAccess(user: User, slug: string): Promise<DriveAccess> {
	const [row] = await db.select({ workspace: schema.workspace, membership: schema.membership })
		.from(schema.workspace)
		.innerJoin(schema.membership, and(eq(schema.membership.workspaceId, schema.workspace.id), eq(schema.membership.userId, user.id)))
		.where(eq(schema.workspace.slug, slug))
	if (!row) throw notFound()
	return { user, ...row }
}

const rankSql = sql`max(case g."role" when 'viewer' then 1 when 'commenter' then 2 when 'editor' then 3 when 'owner' then 4 end)`
/** Grants that apply to the caller. "All members" excludes guests. */
export const grantsForSql = (a: DriveAccess) => sql`((g."subjectType" = 'member' and g."userId" = ${a.user.id})${a.membership.role === 'guest' ? sql`` : sql` or g."subjectType" = 'all_members'`})`
const roleOfRank = (rank: number) => (rank > 0 ? nodeRoles[rank - 1]! : null)
const baseRank = (a: DriveAccess) => (isWorkspaceAdmin(a) ? nodeRoles.length : 0)

/** The node and its ancestors, root first, with the caller's role on each. Empty if the node is not in this workspace. */
export async function nodeChain(a: DriveAccess, nodeId: string): Promise<ChainLink[]> {
	const rows = rowsOf<Omit<ChainLink, 'role'> & { rank: number | null }>(await db.execute(sql`
		with recursive chain as (
			select "id", "parentId", "name", "kind", "mimeType", "size", "trashedAt" is not null as trashed, 0 as depth
			from "node" where "id" = ${nodeId} and "workspaceId" = ${a.workspace.id}
			union all
			select n."id", n."parentId", n."name", n."kind", n."mimeType", n."size", n."trashedAt" is not null, c.depth + 1
			from "node" n join chain c on n."id" = c."parentId"
		)
		select c.*, (select ${rankSql} from "grant" g where g."nodeId" = c."id" and ${grantsForSql(a)}) as rank
		from chain c order by c.depth desc
	`))
	let rank = baseRank(a)
	return rows.map(({ rank: own, ...link }) => {
		rank = Math.max(rank, Number(own ?? 0))
		return { ...link, size: Number(link.size), role: roleOfRank(rank) }
	})
}

/** Highest direct grant on each node, for the caller. */
export async function directRoles(a: DriveAccess, nodeIds: string[]): Promise<Map<string, number>> {
	if (!nodeIds.length) return new Map()
	const rows = rowsOf<{ nodeId: string, rank: number }>(await db.execute(sql`
		select g."nodeId", ${rankSql} as rank from "grant" g
		where g."nodeId" in (${sql.join(nodeIds.map(id => sql`${id}`), sql`, `)}) and ${grantsForSql(a)}
		group by g."nodeId"
	`))
	return new Map(rows.map(r => [r.nodeId, Number(r.rank)]))
}

/** Nodes with the caller's role on each, given the role inherited from their common parent (null at the root). */
export async function withRoles<T extends { id: string }>(a: DriveAccess, nodes: T[], inherited: NodeRole | null) {
	const direct = await directRoles(a, nodes.map(n => n.id))
	const base = Math.max(baseRank(a), inherited ? nodeRoles.indexOf(inherited) + 1 : 0)
	return nodes
		.map(n => ({ ...n, myRole: roleOfRank(Math.max(base, direct.get(n.id) ?? 0)) }))
		.filter((n): n is T & { myRole: NodeRole } => n.myRole !== null)
}

const rankOf = (role: NodeRole) => nodeRoles.indexOf(role) + 1

/**
 * The node, if the caller holds at least `min` on it. 404 when it is missing, in another workspace, invisible to the
 * caller or in the trash (unless `trash: 'include'`); 403 when visible with too low a role.
 */
export async function requireNodeRole(a: DriveAccess, nodeId: string, min: NodeRole, opts: { trash?: 'include' } = {}) {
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
		return { chain: [] as ChainLink[] }
	}
	const { node, chain } = await requireNodeRole(a, parentId, 'editor')
	if (node.kind !== 'folder') throw driveError(400, 'Not a folder')
	return { chain }
}

export const nodeBlobKey = (workspaceId: string, nodeId: string) => `ws/${workspaceId}/n/${nodeId}`

