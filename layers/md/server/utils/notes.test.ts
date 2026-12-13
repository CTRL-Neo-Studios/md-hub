/// <reference types="bun" />
import { expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import * as Y from 'yjs'
import { useTestBlob, useTestDb } from '../../../../test/db'

const { db, schema } = await useTestDb()
const blob = useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const { loadDriveAccess, nodeBlobKey } = await import('../../../drive/server/utils/access')
const { uploadDriveFile } = await import('../../../drive/server/utils/nodes')
const { createWorkspace } = await import('../../../drive/server/utils/workspaces')
const { exportNote, noteText, seedNote } = await import('./notes')

it('a note round-trips through its room: BOM dropped, CRLF becomes LF, size and storage follow the text', async () => {
	const [user] = await db.insert(schema.user).values({ id: 'n1', username: 'n1', email: 'n1@x.org', emailVerified: true }).returning()
	const a = await loadDriveAccess(user!, (await createWorkspace(user!, { name: 'Notes' })).slug)
	const original = new TextEncoder().encode('\uFEFF# Title\r\n\r\nBody\r\n')
	const uploaded = await uploadDriveFile(a, null, { name: 'n.md', type: 'text/markdown', data: original })
	const node = (await db.select().from(schema.node).where(eq(schema.node.id, uploaded.id)))[0]!

	const document = new Y.Doc()
	await seedNote(node, document)
	expect(noteText(document).toString()).toBe('# Title\n\nBody\n')

	noteText(document).insert(noteText(document).length, 'More\n')
	await exportNote(node, document)
	const written = new TextDecoder().decode(blob.files.get(nodeBlobKey(a.workspace.id, node.id)))
	expect(written).toBe('# Title\n\nBody\nMore\n')
	const bytes = new TextEncoder().encode(written).byteLength
	expect((await db.select().from(schema.node).where(eq(schema.node.id, node.id)))[0]!.size).toBe(bytes)
	expect((await db.select().from(schema.workspace).where(eq(schema.workspace.id, a.workspace.id)))[0]!.storageBytes).toBe(bytes)
})
