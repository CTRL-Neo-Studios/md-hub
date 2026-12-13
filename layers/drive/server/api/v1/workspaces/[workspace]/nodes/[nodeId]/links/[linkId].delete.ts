import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { revokeLink } from '#layers/drive/server/utils/sharing'

export default defineHandler(async (event) => {
	await revokeLink(await requireDriveAccess(event), uuidParam(event, 'nodeId'), uuidParam(event, 'linkId'))
})
