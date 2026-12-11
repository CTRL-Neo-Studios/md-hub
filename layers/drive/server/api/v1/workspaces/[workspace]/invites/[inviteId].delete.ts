import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { cancelInvite } from '#layers/drive/server/utils/workspaces'

export default defineHandler(async (event) => {
	await cancelInvite(await requireDriveAccess(event), uuidParam(event, 'inviteId'))
})
