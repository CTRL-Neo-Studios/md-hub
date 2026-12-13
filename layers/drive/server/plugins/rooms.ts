import { useServerHooks } from 'nuxt/server'
import { closeWorkspaceRooms, notifyRoom, useRooms } from '../utils/rooms'

export default defineNitroPlugin(() => {
	useServerHooks().hook('drive:access:changed', ({ workspaceId }) => closeWorkspaceRooms(useRooms(), workspaceId))
	useServerHooks().hook('drive:comments:changed', ({ workspaceId, nodeId, threadId }) =>
		notifyRoom(useRooms(), workspaceId, nodeId, { type: 'comments', threadId }))
	useServerHooks().hook('drive:versions:changed', ({ workspaceId, nodeId }) =>
		notifyRoom(useRooms(), workspaceId, nodeId, { type: 'versions' }))
})
