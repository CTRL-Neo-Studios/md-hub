import { randomBytes } from 'node:crypto'
import { and, desc, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { NodeRole } from '../../shared/utils/drive'
import { driveError, hashLinkToken, requireNodeRole, type DriveAccess } from './access'

const tokenPattern = /^mdh_[\w-]{43}$/
/** Requests one token may make per minute; more answer 429. */
export const tokenLimits = { requestsPerMinute: 60 }
const usage = new Map<string, { minute: number, count: number }>()

/** The member's tokens in this workspace that are not revoked (expired ones included, so they can be revoked too). */
export function listTokens(a: DriveAccess) {
	return db.select({
		id: schema.apiToken.id, name: schema.apiToken.name, maxRole: schema.apiToken.maxRole, nodeId: schema.apiToken.nodeId,
		nodeName: schema.node.name, expiresAt: schema.apiToken.expiresAt, lastUsedAt: schema.apiToken.lastUsedAt, createdAt: schema.apiToken.createdAt,
	})
		.from(schema.apiToken)
		.leftJoin(schema.node, eq(schema.node.id, schema.apiToken.nodeId))
		.where(and(eq(schema.apiToken.workspaceId, a.workspace.id), eq(schema.apiToken.userId, a.user.id), isNull(schema.apiToken.revokedAt)))
		.orderBy(desc(schema.apiToken.createdAt))
}

/** A new token for the member; the secret is returned only here. `nodeId` limits it to that node and below. */
export async function createToken(a: DriveAccess, input: { name: string, maxRole: NodeRole, nodeId?: string | null, expiresAt?: Date | null }) {
	const name = input.name.trim()
	if (!name || name.length > 100) throw driveError(400, 'Invalid name')
	if (input.expiresAt && input.expiresAt <= new Date()) throw driveError(400, 'The expiry must be in the future')
	if (input.nodeId) await requireNodeRole(a, input.nodeId, 'viewer')
	const secret = `mdh_${randomBytes(32).toString('base64url')}`
	const [token] = await db.insert(schema.apiToken).values({
		userId: a.user.id, workspaceId: a.workspace.id, name, tokenHash: hashLinkToken(secret),
		maxRole: input.maxRole, nodeId: input.nodeId ?? null, expiresAt: input.expiresAt ?? null,
	}).returning()
	return { id: token!.id, name, maxRole: token!.maxRole, nodeId: token!.nodeId, expiresAt: token!.expiresAt, secret }
}

export async function revokeToken(a: DriveAccess, tokenId: string) {
	const rows = await db.update(schema.apiToken).set({ revokedAt: new Date() })
		.where(and(eq(schema.apiToken.id, tokenId), eq(schema.apiToken.userId, a.user.id), eq(schema.apiToken.workspaceId, a.workspace.id), isNull(schema.apiToken.revokedAt)))
		.returning()
	if (!rows.length) throw driveError(404, 'No such token')
}

/**
 * The member a token acts for, in its workspace, with its limits (`token` on the caller). Null when the token is unknown,
 * revoked or expired, its member left the workspace or is banned. Throws 429 past `tokenLimits`.
 */
export async function resolveToken(secret: string): Promise<DriveAccess | null> {
	if (!tokenPattern.test(secret)) return null
	const [row] = await db.select({ token: schema.apiToken, workspace: schema.workspace, membership: schema.membership, user: schema.user })
		.from(schema.apiToken)
		.innerJoin(schema.workspace, eq(schema.workspace.id, schema.apiToken.workspaceId))
		.innerJoin(schema.membership, and(eq(schema.membership.workspaceId, schema.apiToken.workspaceId), eq(schema.membership.userId, schema.apiToken.userId)))
		.innerJoin(schema.user, eq(schema.user.id, schema.apiToken.userId))
		.where(and(
			eq(schema.apiToken.tokenHash, hashLinkToken(secret)),
			isNull(schema.apiToken.revokedAt),
			or(isNull(schema.apiToken.expiresAt), gt(schema.apiToken.expiresAt, sql`now()`)),
		))
	if (!row || row.user.banned) return null
	const { token, workspace, membership, user } = row

	const minute = Math.floor(Date.now() / 60_000)
	const used = usage.get(token.id)
	if (used?.minute === minute) {
		if (++used.count > tokenLimits.requestsPerMinute) throw driveError(429, 'Too many requests for this token')
	}
	else {
		usage.set(token.id, { minute, count: 1 })
		// At most one write a minute per token.
		await db.update(schema.apiToken).set({ lastUsedAt: new Date() })
			.where(and(eq(schema.apiToken.id, token.id), or(isNull(schema.apiToken.lastUsedAt), lt(schema.apiToken.lastUsedAt, sql`now() - interval '1 minute'`))))
	}
	return { workspace, membership, user, token: { id: token.id, name: token.name, maxRole: token.maxRole, nodeId: token.nodeId } }
}
