import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { deleteDriveNode } from '#layers/drive/server/utils/nodes'

export default defineHandler(async (event) => {
	await deleteDriveNode(await requireDriveAccess(event), uuidParam(event, 'nodeId'))
})
