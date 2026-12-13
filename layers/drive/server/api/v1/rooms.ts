import { defineWebSocketHandler } from 'nitro/h3'
import { useServerAuth } from '#server/utils/core/useServerAuth'
import { openRoomConnection, useRooms, type RoomConnection } from '#layers/drive/server/utils/rooms'

// The WebSocket for every room. The user, or the guest identity of a visitor without an account, comes from the
// session cookie on the upgrade request; each room the client joins is then authorised on its own (rooms.ts, `onAuthenticate`).
export default defineWebSocketHandler(async (event) => {
	const auth = useServerAuth()
	const user = await auth.getUser(event)
	const guest = user ? undefined : (await auth.getUserSession(event)).guest
	let connection: RoomConnection | undefined
	return {
		upgrade() {
			if (user?.banned || (!user && !guest)) return new Response('Sign in first', { status: 401 })
		},
		open(peer) {
			connection = openRoomConnection(useRooms(), peer, { user, guest })
		},
		message(_peer, message) {
			connection?.handleMessage(message.uint8Array())
		},
		close(_peer, details) {
			connection?.handleClose({ code: details.code ?? 1000, reason: details.reason ?? '' })
		},
	}
})
