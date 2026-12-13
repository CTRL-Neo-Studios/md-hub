/// <reference types="bun" />
import { beforeEach, describe, expect, it } from 'bun:test'
import { eq, sql } from 'drizzle-orm'
import * as Y from 'yjs'
import { useTestBlob, useTestDb } from '../../../../test/db'
import type { User } from '#shared/types/db'
import { createAnchor, resolveAnchor } from '../../shared/anchors'
import { marksOf } from '../../shared/suggestions'

const { db, schema } = await useTestDb()
const blob = useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const { loadDriveAccess, nodeBlobKey } = await import('../../../drive/server/utils/access')
const { uploadDriveFile } = await import('../../../drive/server/utils/nodes')
const { setGrant } = await import('../../../drive/server/utils/sharing')
const { addMember, createWorkspace } = await import('../../../drive/server/utils/workspaces')
const { useRooms } = await import('../../../drive/server/utils/rooms')
const versions = await import('../../../drive/server/utils/versions')
const notes = await import('./notes')
// The md plugin's wiring; test files share one process, so it is registered once for all of them.
await import('../../../../test/md')

const encode = (s: string) => new TextEncoder().encode(s)
const decode = (b?: Uint8Array) => new TextDecoder().decode(b)
const status = (p: Promise<unknown>) => p.then(() => 200, (e: { statusCode?: number }) => e.statusCode ?? 500)

let seq = 0
async function newUser(): Promise<User> {
	const id = `v${++seq}`
	return (await db.insert(schema.user).values({ id, username: id, email: `${id}@x.org`, emailVerified: true }).returning())[0]!
}

let owner: User, a: Awaited<ReturnType<typeof loadDriveAccess>>, node: typeof schema.node.$inferSelect
beforeEach(async () => {
	await db.execute(sql`truncate "workspace", "user" cascade`)
	owner = await newUser()
	a = await loadDriveAccess(owner, (await createWorkspace(owner, { name: 'Versions' })).slug)
	const uploaded = await uploadDriveFile(a, null, { name: 'n.md', type: 'text/markdown', data: encode('Intro.\n\nKeep this sentence.\n\nOld ending.\n') })
	node = (await db.select().from(schema.node).where(eq(schema.node.id, uploaded.id)))[0]!
})
const me = () => ({ kind: 'user' as const, id: owner.id, name: owner.username })

describe('note versions', () => {
	it('an automatic version is made for changed text, at most one per ten minutes, and none for unchanged text', async () => {
		const document = new Y.Doc()
		await notes.seedNote(node, document)
		await notes.autoVersion(node, document, me())
		await notes.autoVersion(node, document, me())
		expect((await versions.listVersions(a, node.id)).map(v => [v.kind, v.author?.name])).toEqual([['auto', owner.username]])

		notes.noteText(document).insert(0, 'More. ')
		await notes.autoVersion(node, document, me())
		expect(await versions.listVersions(a, node.id)).toHaveLength(1)
		await db.update(schema.nodeVersion).set({ createdAt: new Date(Date.now() - notes.autoVersionGap - 1000) })
		await notes.autoVersion(node, document, me())
		const list = await versions.listVersions(a, node.id)
		expect(list).toHaveLength(2)
		expect(decode((await versions.readVersion(a, node.id, list[0]!.id)).data)).toStartWith('More. Intro.')
	})

	it('a restore is one edit in the open room: anchors outside it keep their words, and the text before is saved', async () => {
		const viewer = await newUser()
		await addMember(a, viewer.email, 'member')
		await setGrant(a, node.id, { subjectType: 'member', userId: viewer.id, role: 'viewer' })
		const viewerA = await loadDriveAccess(viewer, a.workspace.slug)

		// Someone has the note open the whole time.
		const held = await useRooms().openDirectConnection(`${a.workspace.id}/${node.id}`, {})
		const text = held.document!.getText('content')
		const v1 = await versions.createNamedVersion(a, me(), node.id, 'First draft')
		await held.transact(() => {
			text.insert(0, '# Title\n')
			text.delete(text.toString().indexOf('Old ending.'), 'Old ending.'.length)
			text.insert(text.toString().length - 1, 'New ending.')
		})
		const before = text.toString()
		const at = before.indexOf('Keep this sentence')
		const anchor = createAnchor(text, at, at + 'Keep this sentence'.length)

		expect(await status(versions.restoreVersion(viewerA, { kind: 'user', id: viewer.id, name: viewer.username }, node.id, v1.id))).toBe(403)
		await versions.restoreVersion(a, me(), node.id, v1.id)

		expect(text.toString()).toBe('Intro.\n\nKeep this sentence.\n\nOld ending.\n')
		const range = resolveAnchor(text, JSON.parse(JSON.stringify(anchor)))!
		expect(text.toString().slice(range.from, range.to)).toBe('Keep this sentence')
		// Viewers read versions; the restore saved the text from just before; the file follows the room.
		const list = await versions.listVersions(viewerA, node.id)
		const saved = list.find(v => v.kind === 'restore')!
		expect(decode((await versions.readVersion(viewerA, node.id, saved.id)).data)).toBe(before)
		expect(decode(blob.files.get(nodeBlobKey(a.workspace.id, node.id)))).toBe(text.toString())

		// Restoring what is already there changes nothing and saves nothing.
		const count = (await versions.listVersions(a, node.id)).length
		await versions.restoreVersion(a, me(), node.id, v1.id)
		expect(await versions.listVersions(a, node.id)).toHaveLength(count)

		// Even then, pending suggestions are rejected: the note holds exactly the version.
		await held.transact(() => {
			const d = held.document!
			const clock = Y.getState(d.store, d.clientID)
			text.insert(0, 'pending ')
			marksOf(d).set('k', { id: 's', by: 'x', name: 'x', kind: 'ins', at: 0, ranges: [[d.clientID, clock, 8]] })
		})
		await versions.restoreVersion(a, me(), node.id, v1.id)
		expect(text.toString()).toBe('Intro.\n\nKeep this sentence.\n\nOld ending.\n')
		expect(marksOf(held.document!).size).toBe(0)
		await held.disconnect()
	})

	it('only named and automatic versions can be deleted; all of them count toward storage until the note is deleted', async () => {
		const used = async () => (await db.select().from(schema.workspace).where(eq(schema.workspace.id, a.workspace.id)))[0]!.storageBytes
		const start = await used()
		const named = await versions.createNamedVersion(a, me(), node.id, 'Named')
		const restored = await versions.addVersion(node, { kind: 'restore', data: encode('abc'), author: null })
		expect(await used()).toBe(start + named.size + 3)
		expect(await status(versions.deleteVersion(a, node.id, restored.id))).toBe(400)
		await versions.deleteVersion(a, node.id, named.id)
		expect(await used()).toBe(start + 3)

		const { trashDriveNode, deleteDriveNode } = await import('../../../drive/server/utils/nodes')
		await trashDriveNode(a, node.id)
		await deleteDriveNode(a, node.id)
		expect(await used()).toBe(0)
		expect([...blob.files.keys()].filter(k => k.startsWith(`ws/${a.workspace.id}/`))).toEqual([])
	})
})
