import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { Author, PublicationView } from '../../shared/utils/drive'
import { driveError, isUniqueViolation, nodeChain, requireNodeRole, type Caller, type DriveAccess } from './access'
import { fileResponse } from './nodes'
import { roomContent, useRooms } from './rooms'
import { addVersion, contentHash } from './versions'

// Publishing needs owner on the node and the workspace policy `publish`. A published page is public: no sign-in.

export type Attachment = { id: string, name: string }

const slugify = (name: string) => name.replace(/\.[^.]+$/, '').normalize('NFKD').toLowerCase()
	.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page'

/** The node's publication, with whether its content changed since. Needs viewer. */
export async function getPublication(caller: Caller, nodeId: string): Promise<PublicationView | null> {
	await requireNodeRole(caller, nodeId, 'viewer')
	const [row] = await db.select({ publication: schema.publication, version: schema.nodeVersion, node: schema.node, by: schema.user.username })
		.from(schema.publication)
		.innerJoin(schema.nodeVersion, eq(schema.nodeVersion.id, schema.publication.versionId))
		.innerJoin(schema.node, eq(schema.node.id, schema.publication.nodeId))
		.leftJoin(schema.user, eq(schema.user.id, schema.publication.publishedBy))
		.where(eq(schema.publication.nodeId, nodeId))
	if (!row) return null
	const current = await roomContent(useRooms(), row.node)
	return {
		path: `/p/${caller.workspace.slug}/${row.publication.slug}`,
		publishedAt: row.publication.publishedAt.toISOString(),
		publishedBy: row.by,
		changed: !current || contentHash(current) !== row.version.contentHash,
	}
}

/**
 * Publishes the node's current content, or republishes it: a `publish` version is saved and the page now shows it.
 * `attachmentsOf` names the files the content shows (the app knows how to read its content); only those are served.
 */
export async function publishNode(a: DriveAccess, author: Author, nodeId: string, attachmentsOf: (data: Uint8Array) => Promise<Attachment[]>) {
	await requireNodeRole(a, nodeId, 'owner')
	if (!a.workspace.policies.publish) throw driveError(403, 'Publishing is off in this workspace')
	const [node] = await db.select().from(schema.node).where(eq(schema.node.id, nodeId))
	const data = await roomContent(useRooms(), node!)
	if (!data) throw driveError(400, 'This file cannot be published')
	const version = await addVersion(node!, { kind: 'publish', data, author })
	const values = { versionId: version.id, attachments: await attachmentsOf(data), publishedBy: a.user.id, publishedAt: new Date() }
	const [existing] = await db.select().from(schema.publication).where(eq(schema.publication.nodeId, nodeId))
	if (existing) {
		await db.update(schema.publication).set(values).where(eq(schema.publication.nodeId, nodeId))
		return getPublication(a, nodeId)
	}
	// A new page gets an address from the file's name, with a number when another page has it.
	const base = slugify(node!.name)
	for (let n = 1; ; n++) {
		try {
			await db.insert(schema.publication).values({ ...values, nodeId, workspaceId: a.workspace.id, slug: n === 1 ? base : `${base}-${n}` })
			return getPublication(a, nodeId)
		} catch (error) {
			if (!isUniqueViolation(error) || n >= 50) throw error
		}
	}
}

/** The page goes away; its `publish` versions stay in the history. Needs owner. */
export async function unpublishNode(a: DriveAccess, nodeId: string) {
	await requireNodeRole(a, nodeId, 'owner')
	const rows = await db.delete(schema.publication).where(eq(schema.publication.nodeId, nodeId)).returning()
	if (!rows.length) throw driveError(404, 'Not published')
}

/** The page at `/p/<workspaceSlug>/<slug>`, if it exists and its workspace allows publishing; null otherwise. */
export async function findPublished(workspaceSlug: string, slug: string) {
	const [row] = await db.select({ publication: schema.publication, workspace: schema.workspace, node: schema.node })
		.from(schema.publication)
		.innerJoin(schema.workspace, eq(schema.workspace.id, schema.publication.workspaceId))
		.innerJoin(schema.node, eq(schema.node.id, schema.publication.nodeId))
		.where(and(eq(schema.workspace.slug, workspaceSlug), eq(schema.publication.slug, slug), isNull(schema.node.trashedAt)))
	return row?.workspace.policies.publish ? row : null
}

/** The workspace's published pages, by file name: what another page may link to. */
export function listPublished(workspaceId: string) {
	return db.select({ name: schema.node.name, slug: schema.publication.slug })
		.from(schema.publication)
		.innerJoin(schema.node, eq(schema.node.id, schema.publication.nodeId))
		.where(and(eq(schema.publication.workspaceId, workspaceId), isNull(schema.node.trashedAt)))
}

/** A file a published page shows, if it is in the page's attachments and is still in its workspace and not in the trash. */
export async function publishedAttachment(workspaceSlug: string, slug: string, nodeId: string) {
	const page = await findPublished(workspaceSlug, slug)
	if (!page?.publication.attachments.some(f => f.id === nodeId)) throw driveError(404, 'Not found')
	// No member is asking: the chain is read only for the trash.
	const chain = await nodeChain({ workspace: page.workspace }, nodeId)
	const file = chain.at(-1)
	if (!file || file.kind !== 'file' || chain.some(l => l.trashed)) throw driveError(404, 'Not found')
	return fileResponse(page.workspace.id, file)
}
