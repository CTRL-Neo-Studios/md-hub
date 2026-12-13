/// <reference types="bun" />
import { beforeEach, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'
import * as Y from 'yjs'
import { useTestBlob, useTestDb } from '../../../../test/db'
import { roomHarness, until, type Peer } from '../../../../test/rooms'
import type { User } from '#shared/types/db'
import { cleanText, marksOf, newSuggestionId, type IdRange } from '../../shared/suggestions'

const { db, schema } = await useTestDb()
const blob = useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const access = await import('../../../drive/server/utils/access')
const nodes = await import('../../../drive/server/utils/nodes')
const sharing = await import('../../../drive/server/utils/sharing')
const ws = await import('../../../drive/server/utils/workspaces')
const rooms = await import('../../../drive/server/utils/rooms')
const notes = await import('./notes')
// The md plugin's wiring (the check, clean exports); registered once for all test files.
await import('../../../../test/md')

const h = roomHarness(rooms)
let seq = 0
async function newUser() {
	const id = `s${++seq}`
	const [user] = await db.insert(schema.user).values({ id, username: `user ${id}`, email: `${id}@x.org`, emailVerified: true }).returning()
	h.users.set(id, user!)
	return user!
}

const BASE = 'hello world'
let owner: User, commenter: User, a: Awaited<ReturnType<typeof access.loadDriveAccess>>, room: string, noteId: string, editor: Peer
beforeEach(async () => {
	h.reset()
	await db.execute(sql`truncate "workspace", "user" cascade`)
	owner = await newUser()
	commenter = await newUser()
	a = await access.loadDriveAccess(owner, (await ws.createWorkspace(owner, { name: 'Suggestions' })).slug)
	await ws.addMember(a, commenter.email, 'member')
	const note = await nodes.uploadDriveFile(a, null, { name: 'n.md', type: 'text/markdown', data: new TextEncoder().encode(BASE) })
	await sharing.setGrant(a, note.id, { subjectType: 'member', userId: commenter.id, role: 'commenter' })
	noteId = note.id
	room = `${a.workspace.id}/${note.id}`
	editor = await h.join(owner, room)
})

const serverText = () => h.server.documents.get(room)!.getText('content')
const who = (user: User) => ({ by: user.id, name: user.username })
/** One update that inserts `s` at `pos` with an `ins` entry. */
function suggest(peer: Peer, pos: number, s: string, author: { by: string, name: string }) {
	const d = peer.provider.document
	d.transact(() => {
		const clock = Y.getState(d.store, d.clientID)
		peer.text.insert(pos, s)
		marksOf(d).set(newSuggestionId(), { id: newSuggestionId(), ...author, kind: 'ins', at: Date.now(), ranges: [[d.clientID, clock, s.length]] })
	})
}
function strike(peer: Peer, pos: number, len: number, author: { by: string, name: string }) {
	const item = Y.createRelativePositionFromTypeIndex(peer.text, pos).item!
	const ranges: IdRange[] = [[item.client, item.clock, len]]
	marksOf(peer.provider.document).set(newSuggestionId(), { id: newSuggestionId(), ...author, kind: 'del', at: Date.now(), ranges })
}
const refused = async (peer: Peer) => {
	await until(() => peer.closes.includes(rooms.refusedReason))
	await Bun.sleep(30)
}

describe('suggestions through the room server', () => {
	it('a commenter is told their role, and their suggestion is applied', async () => {
		const peer = await h.join(commenter, room)
		expect(peer.readOnly()).toBe(false)
		expect(peer.messages.map(m => JSON.parse(m))).toContainEqual({ type: 'role', role: 'commenter' })
		suggest(peer, 5, ' big', who(commenter))
		await until(() => editor.text.toString() === 'hello big world')
		expect(cleanText(serverText())).toBe(BASE)
		strike(peer, 0, 5, who(commenter))
		await until(() => marksOf(editor.provider.document).size === 2)
		expect(peer.closes).toEqual([])
	})

	it('refuses a plain insertion, deleting accepted text and writing outside the note', async () => {
		for (const forge of [
			(p: Peer) => p.text.insert(0, 'plain '),
			(p: Peer) => p.text.delete(0, 5),
			(p: Peer) => p.provider.document.getMap('evil').set('k', 1),
			(p: Peer) => suggest(p, 0, 'as owner ', who(owner)),
		]) {
			const peer = await h.join(commenter, room)
			forge(peer)
			await refused(peer)
			expect(serverText().toString()).toBe(BASE)
			expect(marksOf(h.server.documents.get(room)!).size).toBe(0)
		}
	})

	it('refuses accepting someone else\'s suggestion, striking pending text, and another connection\'s client id', async () => {
		const other = await newUser()
		await ws.addMember(a, other.email, 'member')
		await sharing.setGrant(a, noteId, { subjectType: 'member', userId: other.id, role: 'commenter' })
		const first = await h.join(other, room)
		suggest(first, 0, 'theirs ', who(other))
		await until(() => serverText().toString() === `theirs ${BASE}`)
		const state = () => Y.encodeStateAsUpdate(h.server.documents.get(room)!).toString()
		const before = state()
		for (const forge of [
			(p: Peer) => marksOf(p.provider.document).forEach((_e, key, map) => map.delete(key)),
			(p: Peer) => strike(p, 0, 3, who(commenter)),
			(p: Peer) => {
				// Written in a copy with the other commenter's client id (Yjs would pick a new id for the peer's own document).
				const forged = new Y.Doc()
				Y.applyUpdate(forged, Y.encodeStateAsUpdate(p.provider.document))
				forged.clientID = first.provider.document.clientID
				const vector = Y.encodeStateVector(forged)
				suggest({ ...p, provider: { document: forged } as Peer['provider'], text: forged.getText('content') }, 0, 'stolen id ', who(commenter))
				Y.applyUpdate(p.provider.document, Y.encodeStateAsUpdate(forged, vector))
			},
		]) {
			const peer = await h.join(commenter, room)
			forge(peer)
			await refused(peer)
			expect(state()).toBe(before)
		}
		expect(first.closes).toEqual([])
	})

	it('a guest with a commenter link suggests under their own id only', async () => {
		// Visitors without an account get more than viewing only with anonymous editing on.
		await ws.setWorkspacePolicies(a, { guestLinks: true, anonymousEdit: true })
		a = await access.loadDriveAccess(owner, a.workspace.slug)
		const link = await sharing.createLink(a, noteId, { role: 'commenter' })
		const guest = await h.join(undefined, room, link.token, 'g1')
		suggest(guest, 0, 'guest ', { by: 'g1', name: 'g1' })
		await until(() => serverText().toString() === `guest ${BASE}`)
		const spoof = await h.join(undefined, room, link.token, 'g2')
		suggest(spoof, 0, 'spoof ', { by: 'g1', name: 'g1' })
		await refused(spoof)
		expect(serverText().toString()).toBe(`guest ${BASE}`)
	})

	it('the file, versions and published pages get the clean text; a restore rejects pending suggestions', async () => {
		const peer = await h.join(commenter, room)
		editor.text.insert(BASE.length, '!')
		suggest(peer, 0, 'pending ', who(commenter))
		strike(peer, 8, 5, who(commenter))
		await until(() => serverText().toString() === `pending ${BASE}!` && marksOf(h.server.documents.get(room)!).size === 2)
		const file = () => new TextDecoder().decode(blob.files.get(access.nodeBlobKey(a.workspace.id, noteId)))
		const node = (await db.select().from(schema.node)).find(n => n.id === noteId)!
		expect(new TextDecoder().decode(await rooms.roomContent(h.server, node))).toBe(`${BASE}!`)
		// Written when the room is stored (debounced).
		await until(() => file() === `${BASE}!`)

		notes.restoreNote(h.server.documents.get(room)!, new TextEncoder().encode('restored'))
		await until(() => editor.text.toString() === 'restored')
		expect(marksOf(editor.provider.document).size).toBe(0)
	})
})
