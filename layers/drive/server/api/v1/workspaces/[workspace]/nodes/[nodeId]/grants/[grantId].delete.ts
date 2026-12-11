import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { removeGrant } from '#layers/drive/server/utils/sharing'

export default defineHandler(async (event) => {
	await removeGrant(await requireDriveAccess(event), uuidParam(event, 'nodeId'), uuidParam(event, 'grantId'))
})
