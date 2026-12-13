import { Hocuspocus, type onAuthenticatePayload, type WebSocketLike } from '@hocuspocus/server'
import { useServerHooks } from 'nuxt/server'
import { eq } from 'drizzle-orm'
import * as Y from 'yjs'
import { db, schema } from '@nuxthub/db'
import type { User } from '#shared/types/db'
import { hasNodeRole, type GuestIdentity } from '../../shared/utils/drive'
import { loadDriveAccess, requireNodeRole, resolveLink, type Caller } from './access'

/** What a connection carries from its WebSocket upgrade: the signed-in user, or the identity of a visitor without an account. */
export type RoomContext = { user?: User, guest?: GuestIdentity }
/** The Hocuspocus token of a member, who is known by the session alone. Any other token is a share link's. */
export const memberToken = 'session'

/**
 * Abuse caps. A connection that sends a message over `messageBytes`, or more than `messagesPerSecond`, is closed;
 * so is a writer to a room whose document has passed `roomBytes` (checked before each message, so one message may pass it).
 */
export const roomLimits = { messageBytes: 1024 * 1024, messagesPerSecond: 100, roomBytes: 16 * 1024 * 1024 }
const tooBig = { code: 1009, reason: 'Message Too Big' }

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const roomPattern = new RegExp(`^(${uuid})/(${uuid})$`)

/** Room names are `<workspaceId>/<nodeId>` (plans/README.md, invariant 2). */
export function parseRoomName(name: string) {
	const match = roomPattern.exec(name)
	return match ? { workspaceId: match[1]!, nodeId: match[2]! } : null
}

async function roomNode(documentName: string) {
	const room = parseRoomName(documentName)
	if (!room) return undefined
	const [node] = await db.select().from(schema.node).where(eq(schema.node.id, room.nodeId))
	return node?.workspaceId === room.workspaceId ? node : undefined
}

/** The caller a token makes in the room's workspace: a member by session, or whoever holds the share link. */
async function roomCaller(token: string, context: RoomContext, workspaceId: string): Promise<Caller | null> {
	if (context.user?.banned) return null
	if (token !== memberToken) {
		const caller = await resolveLink(token, context.user)
		return caller?.workspace.id === workspaceId ? caller : null
	}
	return context.user ? loadDriveAccess(context.user, { id: workspaceId }).catch(() => null) : null
}

/** One room server per process: rooms live in memory (plans/README.md, invariant 8). */
export function createRoomServer(timing: { debounce?: number, maxDebounce?: number } = {}) {
	// An upper bound on each open room's document size: its size when loaded or last stored, plus every change since.
	const sizes = new Map<string, number>()
	return new Hocuspocus({
		quiet: true,
		debounce: 2000,
		maxDebounce: 10000,
		...timing,

		// Viewers and commenters may read; editors and owners may write. Runs again on every reconnect,
		// and after `closeWorkspaceRooms` when the client authenticates again.
		async onAuthenticate({ documentName, token, context, connectionConfig }: onAuthenticatePayload<RoomContext>) {
			const room = parseRoomName(documentName)
			const caller = room && await roomCaller(token, context, room.workspaceId)
			const role = caller && await requireNodeRole(caller, room.nodeId, 'viewer').then(r => r.role, () => null)
			// Thrown without a message: Hocuspocus logs every hook error that has one, and a refusal is routine.
			if (!role) throw { reason: 'permission-denied' }
			connectionConfig.readOnly = !hasNodeRole(role, 'editor')
		},

		async onLoadDocument({ documentName, document }) {
			const node = await roomNode(documentName)
			if (!node) return
			const [saved] = await db.select().from(schema.roomState).where(eq(schema.roomState.nodeId, node.id))
			if (saved) Y.applyUpdate(document, saved.state)
			// No room yet: the app that owns the file fills the document from the file's bytes.
			else await useServerHooks().callHook('drive:room:seed', { node, document })
		},

		async afterLoadDocument({ documentName, document }) {
			sizes.set(documentName, Y.encodeStateAsUpdate(document).byteLength)
		},

		async onChange({ documentName, update }) {
			sizes.set(documentName, (sizes.get(documentName) ?? 0) + update.byteLength)
		},

		async beforeHandleMessage({ documentName, connection }) {
			if (connection.readOnly || (sizes.get(documentName) ?? 0) <= roomLimits.roomBytes) return
			connection.webSocket.close(tooBig.code, tooBig.reason)
			throw tooBig
		},

		async afterUnloadDocument({ documentName }) {
			sizes.delete(documentName)
		},

		async onStoreDocument({ documentName, document }) {
			// A node deleted while its room was open has nothing to store into.
			const node = await roomNode(documentName)
			if (!node) return
			const state = Y.encodeStateAsUpdate(document)
			sizes.set(documentName, state.byteLength)
			await db.insert(schema.roomState).values({ nodeId: node.id, state })
				.onConflictDoUpdate({ target: schema.roomState.nodeId, set: { state, updatedAt: new Date() } })
			await useServerHooks().callHook('drive:room:stored', { node, document })
		},
	})
}

let rooms: Hocuspocus | undefined
export const useRooms = () => (rooms ??= createRoomServer())

/** Closes every open room of the workspace; clients reconnect and are authorised again. */
export function closeWorkspaceRooms(server: Hocuspocus, workspaceId: string) {
	for (const name of server.documents.keys())
		if (name.startsWith(`${workspaceId}/`)) server.closeConnections(name)
}

/**
 * Tells everyone in the node's room, if it is open, with a stateless message (`{ type, ...}` as JSON).
 * Clients cannot send these to each other: Hocuspocus refuses broadcasts from clients.
 */
export function notifyRoom(server: Hocuspocus, workspaceId: string, nodeId: string, message: { type: string } & Record<string, unknown>) {
	server.documents.get(`${workspaceId}/${nodeId}`)?.broadcastStateless(JSON.stringify(message))
}

/** The parts of a crossws peer a room connection needs: it hands Hocuspocus a socket and forwards what arrives. */
export type RoomPeer = {
	request: Request
	readonly websocket: { readyState?: number }
	send: (data: unknown) => unknown
	close: (code?: number, reason?: string) => void
}

/**
 * Starts a room connection on a WebSocket peer. Forward its messages and close to the returned connection.
 * Messages over the size or rate caps (`roomLimits`) close the connection instead of reaching a room.
 */
export function openRoomConnection(server: Hocuspocus, peer: RoomPeer, context: RoomContext) {
	// Through the peer's own methods: Bun's socket object does not tolerate being called detached.
	const socket: WebSocketLike = {
		get readyState() { return peer.websocket.readyState ?? 3 },
		send: data => peer.send(data),
		close: (code, reason) => peer.close(code, reason),
	}
	const connection = server.handleConnection(socket, peer.request, context)
	let closed = false
	let second = 0
	let count = 0
	return {
		handleMessage(data: Uint8Array) {
			if (closed) return
			const now = Math.floor(Date.now() / 1000)
			if (now !== second) [second, count] = [now, 0]
			if (data.byteLength <= roomLimits.messageBytes && ++count <= roomLimits.messagesPerSecond) return connection.handleMessage(data)
			closed = true
			peer.close(tooBig.code, tooBig.reason)
		},
		handleClose: (event: { code: number, reason: string }) => connection.handleClose(event),
	}
}
export type RoomConnection = ReturnType<typeof openRoomConnection>
