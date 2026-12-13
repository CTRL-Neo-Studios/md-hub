import { createHash } from 'node:crypto'
import { useServerHooks } from 'nuxt/server'
import { and, desc, eq, sql } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { Author, VersionKind, VersionView } from '../../shared/utils/drive'
import { driveError, requireNodeRole, versionBlobKey, type Caller, type DriveAccess, type DriveNode } from './access'
import { useBlob } from './blob'
import { reserveStorage } from './nodes'
import { documentContent, roomContent, useRooms } from './rooms'

// Reading versions needs viewer; making, naming, deleting and restoring them needs editor.
// shortcut: every version is kept; add thinning of old automatic versions when storage use shows it is needed.

export const contentHash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

type VersionRow = typeof schema.nodeVersion.$inferSelect
const viewOf = (v: VersionRow): VersionView => ({
	id: v.id,
	kind: v.kind,
	label: v.label,
	size: Number(v.size),
	author: v.authorKind ? { kind: v.authorKind, id: v.authorId!, name: v.authorName! } : null,
	createdAt: v.createdAt.toISOString(),
})

const changed = (node: Pick<DriveNode, 'workspaceId' | 'id'>) =>
	useServerHooks().callHook('drive:versions:changed', { workspaceId: node.workspaceId, nodeId: node.id })

/**
 * Saves `data` as a version of the node, from the server side (an app), with no caller to check. A named version must
 * fit the workspace's storage limit (413); the others are counted even past it, like a saved edit.
 */
export async function addVersion(node: DriveNode, input: { kind: VersionKind, label?: string | null, data: Uint8Array, author: Author | null }) {
	const size = input.data.byteLength
	if (input.kind === 'named') await reserveStorage(node.workspaceId, size)
	else await db.update(schema.workspace).set({ storageBytes: sql`${schema.workspace.storageBytes} + ${size}` }).where(eq(schema.workspace.id, node.workspaceId))
	const [version] = await db.insert(schema.nodeVersion).values({
		nodeId: node.id, kind: input.kind, label: input.label ?? null, size, contentHash: contentHash(input.data),
		authorKind: input.author?.kind, authorId: input.author?.id, authorName: input.author?.name,
	}).returning()
	try {
		await useBlob().put(versionBlobKey(node.workspaceId, node.id, version!.id), input.data, { contentType: node.mimeType ?? 'application/octet-stream' })
	} catch (error) {
		await db.delete(schema.nodeVersion).where(eq(schema.nodeVersion.id, version!.id))
		await reserveStorage(node.workspaceId, -size)
		throw error
	}
	await changed(node)
	return viewOf(version!)
}

/** The node's newest version, of one kind or of any. */
export async function newestVersion(nodeId: string, kind?: VersionKind) {
	const [version] = await db.select().from(schema.nodeVersion)
		.where(and(eq(schema.nodeVersion.nodeId, nodeId), kind ? eq(schema.nodeVersion.kind, kind) : undefined))
		.orderBy(desc(schema.nodeVersion.createdAt)).limit(1)
	return version
}

/** The node, whole, if the caller holds `min` on it. */
async function requireNode(caller: Caller, nodeId: string, min: 'viewer' | 'editor') {
	await requireNodeRole(caller, nodeId, min)
	const [node] = await db.select().from(schema.node).where(eq(schema.node.id, nodeId))
	return node!
}

async function requireVersion(nodeId: string, versionId: string) {
	const [version] = await db.select().from(schema.nodeVersion)
		.where(and(eq(schema.nodeVersion.id, versionId), eq(schema.nodeVersion.nodeId, nodeId)))
	if (!version) throw driveError(404, 'No such version')
	return version
}

/** Newest first. */
export async function listVersions(caller: Caller, nodeId: string) {
	await requireNodeRole(caller, nodeId, 'viewer')
	const rows = await db.select().from(schema.nodeVersion)
		.where(eq(schema.nodeVersion.nodeId, nodeId)).orderBy(desc(schema.nodeVersion.createdAt))
	return rows.map(viewOf)
}

/** A version's bytes and the node's type. */
export async function readVersion(caller: Caller, nodeId: string, versionId: string) {
	const node = await requireNode(caller, nodeId, 'viewer')
	const version = await requireVersion(nodeId, versionId)
	const file = await useBlob().get(versionBlobKey(node.workspaceId, node.id, version.id))
	if (!file) throw driveError(404, 'Version content is missing')
	return { data: new Uint8Array(await file.arrayBuffer()), mimeType: node.mimeType ?? 'application/octet-stream' }
}

const checkLabel = (label: string) => {
	const trimmed = label.trim()
	if (!trimmed || trimmed.length > 200) throw driveError(400, 'Invalid name')
	return trimmed
}

/** Saves the node's current content as a version with a name. */
export async function createNamedVersion(a: DriveAccess, author: Author, nodeId: string, label: string) {
	const node = await requireNode(a, nodeId, 'editor')
	const data = await roomContent(useRooms(), node)
	if (!data) throw driveError(400, 'This file has no versions')
	return addVersion(node, { kind: 'named', label: checkLabel(label), data, author })
}

/** Names a version, or renames it; an automatic version that gets a name becomes a named one and is kept as such. */
export async function renameVersion(a: DriveAccess, nodeId: string, versionId: string, label: string) {
	const node = await requireNode(a, nodeId, 'editor')
	const version = await requireVersion(nodeId, versionId)
	const [renamed] = await db.update(schema.nodeVersion)
		.set({ label: checkLabel(label), kind: version.kind === 'auto' ? 'named' : version.kind })
		.where(eq(schema.nodeVersion.id, versionId)).returning()
	await changed(node)
	return viewOf(renamed!)
}

/** Only named and automatic versions can be deleted: the others record a restore or what was published. */
export async function deleteVersion(a: DriveAccess, nodeId: string, versionId: string) {
	const node = await requireNode(a, nodeId, 'editor')
	const version = await requireVersion(nodeId, versionId)
	if (version.kind !== 'auto' && version.kind !== 'named') throw driveError(400, 'This version cannot be deleted')
	await db.delete(schema.nodeVersion).where(eq(schema.nodeVersion.id, versionId))
	await reserveStorage(node.workspaceId, -Number(version.size))
	await useBlob().del(versionBlobKey(node.workspaceId, node.id, versionId))
	await changed(node)
}

/**
 * Makes the node's content what the version holds, as one edit in its room that everyone in it sees live. The content from
 * just before is saved first as a `restore` version, so the restore can itself be undone. Nothing happens when they are equal.
 */
export async function restoreVersion(a: DriveAccess, author: Author, nodeId: string, versionId: string) {
	const node = await requireNode(a, nodeId, 'editor')
	const { data } = await readVersion(a, nodeId, versionId)
	const connection = await useRooms().openDirectConnection(`${node.workspaceId}/${node.id}`, { user: a.user })
	try {
		const document = connection.document!
		const current = await documentContent(node, document)
		if (!current) throw driveError(400, 'This file has no versions')
		// The same bytes: nothing to keep, but the app still makes the room hold exactly `data` (md rejects pending suggestions).
		if (contentHash(current) !== contentHash(data)) await addVersion(node, { kind: 'restore', data: current, author })
		await useServerHooks().callHook('drive:room:restore', { node, document, data })
	} finally {
		// Stores the room right away, which writes the file.
		await connection.disconnect()
	}
}
