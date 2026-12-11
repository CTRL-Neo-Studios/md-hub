import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { trashDriveNode } from '#layers/drive/server/utils/nodes'

export default defineHandler(async (event) => {
	await trashDriveNode(await requireDriveAccess(event), uuidParam(event, 'nodeId'))
})
