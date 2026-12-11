import { defineHandler, getRouterParam } from 'nuxt/server'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { removeMember } from '#layers/drive/server/utils/workspaces'

export default defineHandler(async (event) => {
	await removeMember(await requireDriveAccess(event), getRouterParam(event, 'userId')!)
})
