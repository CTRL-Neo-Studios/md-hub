import { afterAll } from 'bun:test'
import crossws from 'crossws/adapters/bun'
import { HocuspocusProvider } from '@hocuspocus/provider'
import type * as Y from 'yjs'
import type { User } from '#shared/types/db'
import type * as RoomsModule from '../layers/drive/server/utils/rooms'

type Rooms = typeof RoomsModule
type RoomConnection = RoomsModule.RoomConnection

export const until = async (check: () => boolean, ms = 3000) => {
	for (const end = Date.now() + ms; !check();) {
		if (Date.now() > end) throw new Error('timed out')
		await Bun.sleep(10)
	}
}

export type Peer = {
	provider: HocuspocusProvider, text: Y.Text, failed: () => string | undefined, readOnly: () => boolean, disconnects: () => number
	/** Stateless messages received from the server. */
	messages: string[]
	/** The reasons the server gave for closing the room's connection. */
	closes: string[]
}

/**
 * The rooms route, as server/api/v1/rooms.ts wires it, with the user named by `?as=` (or a guest by `?guest=`)
 * instead of a session cookie. `rooms` is imported after the test database and blob mocks are registered.
 */
export function roomHarness(rooms: Rooms) {
	const connections = new WeakMap<object, RoomConnection>()
	const open: HocuspocusProvider[] = []
	const harness = {
		server: rooms.createRoomServer({ debounce: 20, maxDebounce: 50 }),
		users: new Map<string, User>(),
		/** Closes the last test's providers and starts a new room server. */
		reset() {
			for (const p of open.splice(0)) p.destroy()
			harness.server = rooms.createRoomServer({ debounce: 20, maxDebounce: 50 })
		},
		join,
	}
	const adapter = crossws({
		hooks: {
			open(peer) {
				const params = new URL(peer.request.url).searchParams
				const guest = params.get('guest')
				const context = { user: harness.users.get(params.get('as') ?? ''), guest: guest ? { id: guest, name: guest, color: '#000000' } : undefined }
				connections.set(peer, rooms.openRoomConnection(harness.server, peer, context))
			},
			message(peer, message) { connections.get(peer)?.handleMessage(message.uint8Array()) },
			close(peer, details) { connections.get(peer)?.handleClose({ code: details.code ?? 1000, reason: details.reason ?? '' }) },
		},
	})
	const http = Bun.serve({ port: 0, websocket: adapter.websocket, fetch: (request, s) => adapter.handleUpgrade(request, s) })
	afterAll(() => http.stop(true))

	/** Joins as a member (`user`), or through a share link (`token`) as that user or as a guest without an account. */
	async function join(user: User | undefined, room: string, token = rooms.memberToken, guest = 'visitor'): Promise<Peer> {
		let failed: string | undefined
		let readOnly = false
		let disconnects = 0
		const messages: string[] = []
		const closes: string[] = []
		// As the note page does: when the server closes the room (access changed), authenticate again; a refused update ends it.
		const provider: HocuspocusProvider = new HocuspocusProvider({
			onClose: ({ event }) => {
				closes.push(event.reason)
				if (event.reason !== rooms.refusedReason) void provider.authenticate()
			},
			url: `ws://localhost:${http.port}/?${user ? `as=${user.id}` : `guest=${guest}`}`,
			name: room,
			token,
			onAuthenticationFailed: ({ reason }) => { failed = reason },
			onAuthenticated: ({ scope }) => { readOnly = scope === 'readonly' },
			onDisconnect: () => { disconnects++ },
			onStateless: ({ payload }) => { messages.push(payload) },
		})
		open.push(provider)
		await until(() => provider.isSynced || failed !== undefined)
		return { provider, text: provider.document.getText('content'), failed: () => failed, readOnly: () => readOnly, disconnects: () => disconnects, messages, closes }
	}

	return harness
}
