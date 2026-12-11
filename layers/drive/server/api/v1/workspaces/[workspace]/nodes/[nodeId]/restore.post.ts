import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { restoreDriveNode } from '#layers/drive/server/utils/nodes'

export default defineHandler(async (event) => {
	await restoreDriveNode(await requireDriveAccess(event), uuidParam(event, 'nodeId'))
})
