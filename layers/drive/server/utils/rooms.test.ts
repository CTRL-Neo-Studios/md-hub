/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'
import { useServerHooks } from 'nuxt/server'
import crossws from 'crossws/adapters/bun'
import { HocuspocusProvider } from '@hocuspocus/provider'
import type * as Y from 'yjs'
import { useTestBlob, useTestDb } from '../../../../test/db'
import type { User } from '#shared/types/db'
import type { RoomConnection } from './rooms'

const { db, schema } = await useTestDb()
useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const access = await import('./access')
const nodes = await import('./nodes')
const sharing = await import('./sharing')
const ws = await import('./workspaces')
const rooms = await import('./rooms')
const comments = await import('./comments')

// The rooms route, as server/api/v1/rooms.ts wires it, with the user named by `?as=` (or a guest by `?guest=`)
// instead of a session cookie.
let server = rooms.createRoomServer({ debounce: 20, maxDebounce: 50 })
const users = new Map<string, User>()
const connections = new WeakMap<object, RoomConnection>()
const adapter = crossws({
	hooks: {
		open(peer) {
			const params = new URL(peer.request.url).searchParams
			const guest = params.get('guest')
			const context = { user: users.get(params.get('as') ?? ''), guest: guest ? { id: guest, name: guest, color: '#000000' } : undefined }
			connections.set(peer, rooms.openRoomConnection(server, peer, context))
		},
		message(peer, message) { connections.get(peer)?.handleMessage(message.uint8Array()) },
		close(peer, details) { connections.get(peer)?.handleClose({ code: details.code ?? 1000, reason: details.reason ?? '' }) },
	},
})
const http = Bun.serve({ port: 0, websocket: adapter.websocket, fetch: (request, s) => adapter.handleUpgrade(request, s) })
afterAll(() => http.stop(true))

// The rooms plugin's wiring, and a record of what apps would be told.
const stored: string[] = []
useServerHooks().hook('drive:access:changed', ({ workspaceId }) => rooms.closeWorkspaceRooms(server, workspaceId))
useServerHooks().hook('drive:comments:changed', ({ workspaceId, nodeId, threadId }) =>
	rooms.notifyRoom(server, workspaceId, nodeId, { type: 'comments', threadId }))
useServerHooks().hook('drive:room:stored', ({ document }) => { stored.push(document.getText('content').toString()) })
useServerHooks().hook('drive:room:seed', ({ node, document }) => { if (node.name === 'seeded.md') document.getText('content').insert(0, 'from the file') })

const until = async (check: () => boolean, ms = 3000) => {
	for (const end = Date.now() + ms; !check();) {
		if (Date.now() > end) throw new Error('timed out')
		await Bun.sleep(10)
	}
}

type Peer = {
	provider: HocuspocusProvider, text: Y.Text, failed: () => string | undefined, readOnly: () => boolean, disconnects: () => number
	/** Stateless messages received from the server. */
	messages: string[]
}
const open: HocuspocusProvider[] = []
/** Joins as a member (`user`), or through a share link (`token`) as that user or as a guest without an account. */
async function join(user: User | undefined, room: string, token = rooms.memberToken): Promise<Peer> {
	let failed: string | undefined
	let readOnly = false
	let disconnects = 0
	const messages: string[] = []
	// As the note page does: when the server closes the room (access changed), authenticate again.
	const provider: HocuspocusProvider = new HocuspocusProvider({
		onClose: () => void provider.authenticate(),
		url: `ws://localhost:${http.port}/?${user ? `as=${user.id}` : 'guest=visitor'}`,
		name: room,
		token,
		onAuthenticationFailed: ({ reason }) => { failed = reason },
		onAuthenticated: ({ scope }) => { readOnly = scope === 'readonly' },
		onDisconnect: () => { disconnects++ },
		onStateless: ({ payload }) => { messages.push(payload) },
	})
	open.push(provider)
	await until(() => provider.isSynced || failed !== undefined)
	return { provider, text: provider.document.getText('content'), failed: () => failed, readOnly: () => readOnly, disconnects: () => disconnects, messages }
}

let seq = 0
async function newUser() {
	const id = `r${++seq}`
	const [user] = await db.insert(schema.user).values({ id, username: id, email: `${id}@x.org`, emailVerified: true }).returning()
	users.set(id, user!)
	return user!
}

const defaultLimits = { ...rooms.roomLimits }
let owner: User, viewer: User, a: Awaited<ReturnType<typeof access.loadDriveAccess>>, room: string, noteId: string
beforeEach(async () => {
	for (const p of open.splice(0)) p.destroy()
	Object.assign(rooms.roomLimits, defaultLimits)
	await db.execute(sql`truncate "workspace", "user" cascade`)
	stored.length = 0
	server = rooms.createRoomServer({ debounce: 20, maxDebounce: 50 })
	owner = await newUser()
	viewer = await newUser()
	a = await access.loadDriveAccess(owner, (await ws.createWorkspace(owner, { name: 'Rooms' })).slug)
	await ws.addMember(a, viewer.email, 'member')
	const note = await nodes.uploadDriveFile(a, null, { name: 'n.md', type: 'text/markdown', data: new Uint8Array() })
	await sharing.setGrant(a, note.id, { subjectType: 'member', userId: viewer.id, role: 'viewer' })
	noteId = note.id
	room = `${a.workspace.id}/${note.id}`
})

describe('rooms', () => {
	it('an editor\'s text is saved and handed to the app; a new server loads it back', async () => {
		const editor = await join(owner, room)
		editor.text.insert(0, 'hello')
		await until(() => stored.includes('hello'))
		server = rooms.createRoomServer()
		const again = await join(owner, room)
		expect(again.text.toString()).toBe('hello')
	})

	it('a viewer is read-only, and the server drops what it sends anyway', async () => {
		const editor = await join(owner, room)
		editor.text.insert(0, 'base')
		const peer = await join(viewer, room)
		expect(peer.readOnly()).toBe(true)
		expect(peer.text.toString()).toBe('base')
		peer.text.insert(0, 'forged ')
		editor.text.insert(4, '!')
		await until(() => peer.text.toString().endsWith('!'))
		await Bun.sleep(100)
		expect(server.documents.get(room)!.getText('content').toString()).toBe('base!')
		expect(editor.text.toString()).toBe('base!')
	})

	it('removing access ends the session and the room refuses the reconnect', async () => {
		const peer = await join(viewer, room)
		expect(peer.failed()).toBeUndefined()
		const grant = (await sharing.listGrants(a, noteId)).find(g => g.userId === viewer.id)!
		await sharing.removeGrant(a, noteId, grant.id)
		await until(() => peer.failed() !== undefined)
	})

	it('a role raised while connected takes effect without reloading', async () => {
		const peer = await join(viewer, room)
		expect(peer.readOnly()).toBe(true)
		await sharing.setGrant(a, noteId, { subjectType: 'member', userId: viewer.id, role: 'editor' })
		await until(() => !peer.readOnly() && peer.provider.isSynced)
		peer.text.insert(0, 'now editing')
		await until(() => server.documents.get(room)?.getText('content').toString() === 'now editing')
	})

	it('nobody outside the workspace, nobody signed out, and no malformed room', async () => {
		const outsider = await newUser()
		expect((await join(outsider, room)).failed()).toBeDefined()
		expect((await join({ ...owner, id: 'nobody' }, room)).failed()).toBeDefined()
		expect((await join(owner, `${a.workspace.id}/not-a-node`)).failed()).toBeDefined()
		// A node id paired with another workspace's id.
		const other = await access.loadDriveAccess(outsider, (await ws.createWorkspace(outsider, { name: 'Other' })).slug)
		expect((await join(outsider, `${other.workspace.id}/${noteId}`)).failed()).toBeDefined()
	})

	it('a share link lets a guest in with the role the policy allows, and revoking it ends the session', async () => {
		await ws.setWorkspacePolicies(a, { guestLinks: true, anonymousEdit: true })
		a = await access.loadDriveAccess(owner, a.workspace.slug)
		const link = await sharing.createLink(a, noteId, { role: 'editor' })
		const guest = await join(undefined, room, link.token)
		expect(guest.readOnly()).toBe(false)
		guest.text.insert(0, 'by a guest')
		await until(() => server.documents.get(room)?.getText('content').toString() === 'by a guest')
		// Anonymous editing switched off: the open session drops to read-only without reloading.
		await ws.setWorkspacePolicies(a, { anonymousEdit: false })
		await until(() => guest.readOnly() && guest.provider.isSynced)
		await sharing.revokeLink(a, noteId, link.id)
		await until(() => guest.failed() !== undefined)
		expect((await join(undefined, room, link.token)).failed()).toBeDefined()
	})

	it('a share link opens nothing in another workspace, and no token opens a room for a visitor without an account', async () => {
		await ws.setWorkspacePolicies(a, { guestLinks: true })
		a = await access.loadDriveAccess(owner, a.workspace.slug)
		const link = await sharing.createLink(a, noteId, { role: 'viewer' })
		const outsider = await newUser()
		const other = await access.loadDriveAccess(outsider, (await ws.createWorkspace(outsider, { name: 'Other' })).slug)
		const foreign = await nodes.uploadDriveFile(other, null, { name: 'f.md', type: 'text/markdown', data: new Uint8Array() })
		expect((await join(undefined, `${other.workspace.id}/${foreign.id}`, link.token)).failed()).toBeDefined()
		expect((await join(undefined, `${other.workspace.id}/${noteId}`, link.token)).failed()).toBeDefined()
		expect((await join(undefined, room)).failed()).toBeDefined()
	})

	it('a message over the size cap is refused and its connection closed', async () => {
		rooms.roomLimits.messageBytes = 2000
		const watcher = await join(viewer, room)
		const editor = await join(owner, room)
		editor.text.insert(0, 'x'.repeat(5000))
		await until(() => editor.disconnects() > 0)
		await Bun.sleep(100)
		expect(watcher.text.toString()).toBe('')
		expect(stored).toEqual([])
	})

	it('a writer is closed once the document passes the room cap', async () => {
		rooms.roomLimits.roomBytes = 3000
		const watcher = await join(viewer, room)
		const editor = await join(owner, room)
		for (let i = 0; i < 20 && !editor.disconnects(); i++) {
			editor.text.insert(0, 'y'.repeat(500))
			await Bun.sleep(30)
		}
		expect(editor.disconnects()).toBeGreaterThan(0)
		// At most one message gets past the cap.
		await Bun.sleep(100)
		expect(watcher.text.length).toBeLessThanOrEqual(4000)
	})

	it('a new comment reaches everyone in the note\'s room, readers included', async () => {
		const peer = await join(viewer, room)
		const { id } = await comments.createThread(a, { kind: 'user', id: owner.id, name: owner.username }, noteId, { anchor: {}, quote: '', body: 'hi' })
		await until(() => peer.messages.length > 0)
		expect(JSON.parse(peer.messages[0]!)).toEqual({ type: 'comments', threadId: id })
	})

	it('an empty room is seeded by the app, and opening it without editing stores nothing', async () => {
		const seeded = await nodes.uploadDriveFile(a, null, { name: 'seeded.md', type: 'text/markdown', data: new Uint8Array() })
		const peer = await join(owner, `${a.workspace.id}/${seeded.id}`)
		expect(peer.text.toString()).toBe('from the file')
		await Bun.sleep(150)
		expect(stored).toEqual([])
	})
})
