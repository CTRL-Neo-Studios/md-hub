import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { unpublishNode } from '#layers/drive/server/utils/publications'

export default defineHandler(async (event) => {
	await unpublishNode(await requireDriveAccess(event), uuidParam(event, 'nodeId'))
})
