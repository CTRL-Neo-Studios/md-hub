import { createError } from 'nuxt/server'
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { hasNodeRole, type NodeRole } from '../../shared/utils/drive'
import {
	accessChanged, baseRank, driveError, grantsForSql, isUniqueViolation, isWorkspaceAdmin, nodeBlobKey, nodeChain, ownRankSql,
	rankCap, requireDestination, requireNodeRole, roleOfRank, rowsOf, versionBlobKey, withRoles, type Caller, type DriveAccess,
} from './access'
import { useBlob } from './blob'

const nameTaken = () => driveError(409, 'Something with that name is already there')

/** 1 to 255 characters, no slash, not `.` or `..`. */
export function checkNodeName(name: string) {
	const trimmed = name.trim()
	if (!trimmed || trimmed.length > 255 || trimmed.includes('/') || trimmed === '.' || trimmed === '..') throw driveError(400, 'Invalid name')
	return trimmed
}

/** Children of a folder (or of the root), folders first, with the caller's role on each; only those the caller can see. */
export async function listDriveChildren(a: Caller, parentId: string | null) {
	const inherited = parentId ? (await requireNodeRole(a, parentId, 'viewer')).role : null
	const children = await db.select().from(schema.node)
		.where(and(
			eq(schema.node.workspaceId, a.workspace.id),
			parentId ? eq(schema.node.parentId, parentId) : isNull(schema.node.parentId),
			isNull(schema.node.trashedAt),
		))
		.orderBy(desc(schema.node.kind), asc(schema.node.name))
	return withRoles(a, children, inherited)
}

/** The node with the caller's role, and the ancestors the caller can see (root first). */
export async function getDriveNode(a: Caller, nodeId: string) {
	const { role, chain } = await requireNodeRole(a, nodeId, 'viewer')
	const [node] = await db.select().from(schema.node).where(eq(schema.node.id, nodeId))
	// Access only widens downwards, so the visible ancestors are an unbroken run just above the node.
	const path = chain.slice(0, -1).filter(l => l.role).map(({ id, name }) => ({ id, name }))
	return { node: { ...node!, myRole: role }, path }
}

/** Creates a node and makes its creator its owner. Storage must already be reserved for `size`. */
async function insertNode(a: DriveAccess, values: { parentId: string | null, kind: 'folder' | 'file', name: string, mimeType?: string | null, size?: number }) {
	try {
		return await db.transaction(async (tx) => {
			const [node] = await tx.insert(schema.node).values({ ...values, workspaceId: a.workspace.id, createdBy: a.user.id }).returning()
			await tx.insert(schema.grant).values({ nodeId: node!.id, subjectType: 'member', userId: a.user.id, role: 'owner', createdBy: a.user.id })
			return { ...node!, myRole: 'owner' as NodeRole }
		})
	} catch (error) {
		if (isUniqueViolation(error)) throw nameTaken()
		throw error
	}
}

export async function createDriveFolder(a: DriveAccess, parentId: string | null, name: string) {
	await requireDestination(a, parentId)
	return insertNode(a, { parentId, kind: 'folder', name: checkNodeName(name) })
}

/** Adds `bytes` to the workspace's storage use, or refuses when that would pass its limit. Negative to release. */
export async function reserveStorage(workspaceId: string, bytes: number) {
	const rows = await db.update(schema.workspace)
		.set({ storageBytes: sql`${schema.workspace.storageBytes} + ${bytes}` })
		.where(and(
			eq(schema.workspace.id, workspaceId),
			sql`(${bytes} <= 0 or ${schema.workspace.limits}->>'storageBytes' is null
				or ${schema.workspace.storageBytes} + ${bytes} <= (${schema.workspace.limits}->>'storageBytes')::bigint)`,
		))
		.returning({ id: schema.workspace.id })
	if (!rows.length) throw driveError(413, 'Storage limit reached')
}

/** Browsers often send no type for `.md` files. */
const typeOf = (name: string, type?: string) =>
	type && type !== 'application/octet-stream' ? type : /\.(md|markdown)$/i.test(name) ? 'text/markdown' : 'application/octet-stream'

/** Creates a file node with these bytes; an empty `data` makes a new empty file of that type (a new note). */
export async function uploadDriveFile(a: DriveAccess, parentId: string | null, file: { name: string, type?: string, data: Uint8Array }) {
	await requireDestination(a, parentId)
	const name = checkNodeName(file.name)
	const size = file.data.byteLength
	await reserveStorage(a.workspace.id, size)
	let node
	try {
		node = await insertNode(a, { parentId, kind: 'file', name, mimeType: typeOf(name, file.type), size })
	} catch (error) {
		await reserveStorage(a.workspace.id, -size)
		throw error
	}
	try {
		await useBlob().put(nodeBlobKey(a.workspace.id, node.id), file.data, { contentType: node.mimeType! })
	} catch (error) {
		await db.delete(schema.node).where(eq(schema.node.id, node.id))
		await reserveStorage(a.workspace.id, -size)
		throw error
	}
	return node
}

/**
 * Replaces a file's bytes from the server side (an app saving its document), with no caller to check.
 * The workspace's storage use follows the new size even past its limit: an edit already made cannot be refused.
 */
export async function writeDriveFile(node: { id: string, workspaceId: string, size: number, mimeType: string | null }, data: Uint8Array) {
	await useBlob().put(nodeBlobKey(node.workspaceId, node.id), data, { contentType: node.mimeType ?? 'application/octet-stream' })
	await db.update(schema.node).set({ size: data.byteLength }).where(eq(schema.node.id, node.id))
	await db.update(schema.workspace)
		.set({ storageBytes: sql`${schema.workspace.storageBytes} + ${data.byteLength - node.size}` })
		.where(eq(schema.workspace.id, node.workspaceId))
}

/** The file node and its blob key, for a caller who can view it. */
export async function requireDriveFile(a: Caller, nodeId: string) {
	const { node } = await requireNodeRole(a, nodeId, 'viewer')
	if (node.kind !== 'file') throw driveError(400, 'Not a file')
	return { node, key: nodeBlobKey(a.workspace.id, node.id) }
}

// Raster images may show inline; everything else downloads, so uploaded HTML or SVG never runs on this origin.
const inlineTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])

/** The file's bytes as a response, for a caller who can view it. */
export async function driveFileResponse(a: Caller, nodeId: string) {
	const { node } = await requireDriveFile(a, nodeId)
	return fileResponse(a.workspace.id, node)
}

/** A file's bytes as a response, with no access check: the caller has made one. */
export async function fileResponse(workspaceId: string, node: { id: string, name: string, mimeType: string | null }) {
	const bytes = await useBlob().get(nodeBlobKey(workspaceId, node.id))
	if (!bytes) throw createError({ statusCode: 404, statusMessage: 'File content is missing' })
	const type = node.mimeType ?? 'application/octet-stream'
	return new Response(bytes, {
		headers: {
			'content-type': type,
			'content-disposition': `${inlineTypes.has(type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(node.name)}`,
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, no-store',
		},
	})
}

export async function renameDriveNode(a: DriveAccess, nodeId: string, name: string) {
	await requireNodeRole(a, nodeId, 'editor')
	try {
		const [node] = await db.update(schema.node).set({ name: checkNodeName(name) }).where(eq(schema.node.id, nodeId)).returning()
		return node!
	} catch (error) {
		if (isUniqueViolation(error)) throw nameTaken()
		throw error
	}
}

/** Moves within the workspace. Needs editor on the node and on the destination; never into itself or below itself. */
export async function moveDriveNode(a: DriveAccess, nodeId: string, parentId: string | null) {
	await requireNodeRole(a, nodeId, 'editor')
	const { chain } = await requireDestination(a, parentId)
	if (chain.some(l => l.id === nodeId)) throw driveError(400, 'Cannot move a folder into itself')
	let node
	try {
		[node] = await db.update(schema.node).set({ parentId }).where(eq(schema.node.id, nodeId)).returning()
	} catch (error) {
		if (isUniqueViolation(error)) throw nameTaken()
		throw error
	}
	// What the node inherits changes with its folder.
	await accessChanged(a.workspace.id)
	return node!
}

export async function trashDriveNode(a: DriveAccess, nodeId: string) {
	await requireNodeRole(a, nodeId, 'editor')
	await db.update(schema.node).set({ trashedAt: new Date() }).where(eq(schema.node.id, nodeId))
	// Published pages of the node and of everything below it go away; restoring does not bring them back.
	await db.execute(sql`
		with recursive sub as (
			select "id" from "node" where "id" = ${nodeId}
			union all
			select n."id" from "node" n join sub s on n."parentId" = s."id"
		)
		delete from "publication" where "nodeId" in (select "id" from sub)
	`)
	await accessChanged(a.workspace.id)
}

export async function restoreDriveNode(a: DriveAccess, nodeId: string) {
	const { chain } = await requireNodeRole(a, nodeId, 'editor', { trash: 'include' })
	if (!chain.at(-1)!.trashed) throw driveError(400, 'Not in the trash')
	try {
		await db.update(schema.node).set({ trashedAt: null }).where(eq(schema.node.id, nodeId))
	} catch (error) {
		if (isUniqueViolation(error)) throw nameTaken()
		throw error
	}
}

/** Nodes put in the trash themselves (not those inside a trashed folder) that the caller can edit. */
export async function listDriveTrash(a: DriveAccess) {
	const trashed = await db.select().from(schema.node)
		.where(and(eq(schema.node.workspaceId, a.workspace.id), isNotNull(schema.node.trashedAt)))
		.orderBy(desc(schema.node.trashedAt))
	// shortcut: one chain query per trashed node; batch it if trash lists grow large.
	const roles = await Promise.all(trashed.map(n => nodeChain(a, n.id).then(c => c.at(-1)?.role ?? null)))
	return trashed.map((n, i) => ({ ...n, myRole: roles[i]! })).filter(n => hasNodeRole(n.myRole, 'editor'))
}

/** Deletes a trashed node and everything below it, rows first, then the files' and their versions' bytes. Needs owner. */
export async function deleteDriveNode(a: DriveAccess, nodeId: string) {
	const { chain } = await requireNodeRole(a, nodeId, 'owner', { trash: 'include' })
	if (!chain.at(-1)!.trashed) throw driveError(400, 'Move it to the trash first')
	const files = rowsOf<{ id: string, size: number }>(await db.execute(sql`
		with recursive sub as (
			select "id", "kind", "size" from "node" where "id" = ${nodeId}
			union all
			select n."id", n."kind", n."size" from "node" n join sub s on n."parentId" = s."id"
		)
		select "id", "size" from sub where "kind" = 'file'
	`))
	const versions = files.length
		? await db.select({ id: schema.nodeVersion.id, nodeId: schema.nodeVersion.nodeId, size: schema.nodeVersion.size }).from(schema.nodeVersion)
			.where(inArray(schema.nodeVersion.nodeId, files.map(f => f.id)))
		: []
	await db.delete(schema.node).where(eq(schema.node.id, nodeId))
	await reserveStorage(a.workspace.id, -[...files, ...versions].reduce((sum, f) => sum + Number(f.size), 0))
	// Bytes go last: if this fails, what is left is unreachable storage, never a file that lost its content.
	const keys = [...files.map(f => nodeBlobKey(a.workspace.id, f.id)), ...versions.map(v => versionBlobKey(a.workspace.id, v.nodeId, v.id))]
	if (keys.length) await useBlob().del(keys)
	await accessChanged(a.workspace.id)
}

/** Files of a type (`text/markdown`) or family (`image/`) anywhere in the workspace that the caller can see. */
export async function listDriveFiles(a: Caller, mimeType: string) {
	// A subtree token sees only its node and what is below it.
	const scope = a.token?.nodeId
	const rows = rowsOf<{ id: string, parentId: string | null, name: string, mimeType: string, rank: number }>(await db.execute(sql`
		with recursive tree as (
			select n."id", n."parentId", n."name", n."kind", n."mimeType", greatest(${baseRank(a)}::int, ${ownRankSql(a, sql`n."id"`)}) as rank,
				${scope ? sql`n."id" = ${scope}` : sql`true`} as "inScope"
			from "node" n where n."workspaceId" = ${a.workspace.id} and n."parentId" is null and n."trashedAt" is null
			union all
			select c."id", c."parentId", c."name", c."kind", c."mimeType", greatest(t.rank, ${ownRankSql(a, sql`c."id"`)}),
				${scope ? sql`t."inScope" or c."id" = ${scope}` : sql`true`}
			from "node" c join tree t on c."parentId" = t."id" where c."trashedAt" is null
		)
		select "id", "parentId", "name", "mimeType", least(rank, ${rankCap(a)}::int) as rank from tree
		where rank > 0 and "inScope" and "kind" = 'file' and "mimeType" like ${`${mimeType.replace(/[%_\\]/g, '\\$&')}%`}
		order by "name"
	`))
	return rows.map(({ rank, ...file }) => ({ ...file, myRole: roleOfRank(Number(rank))! }))
}

/** Nodes granted to the caller directly whose folder the caller cannot open: otherwise they would be unreachable. */
export async function listDriveShared(a: DriveAccess) {
	if (isWorkspaceAdmin(a)) return []
	const granted = rowsOf<{ id: string }>(await db.execute(sql`
		select distinct n."id" from "node" n join "grant" g on g."nodeId" = n."id"
		where n."workspaceId" = ${a.workspace.id} and n."parentId" is not null and n."trashedAt" is null
			and ${grantsForSql(a)}
	`))
	// shortcut: one chain query per granted node; batch it if people get shared many separate items.
	const chains = await Promise.all(granted.map(g => nodeChain(a, g.id)))
	const ids = chains.filter(c => c.at(-1)?.role && !c.some(l => l.trashed) && !c.at(-2)?.role).map(c => c.at(-1)!.id)
	if (!ids.length) return []
	const nodes = await db.select().from(schema.node).where(sql`${schema.node.id} in (${sql.join(ids.map(id => sql`${id}`), sql`, `)})`).orderBy(asc(schema.node.name))
	return nodes.map(n => ({ ...n, myRole: chains.find(c => c.at(-1)!.id === n.id)!.at(-1)!.role! }))
}
