import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { deleteVersion } from '#layers/drive/server/utils/versions'

export default defineHandler(async (event) => {
	await deleteVersion(await requireDriveAccess(event), uuidParam(event, 'nodeId'), uuidParam(event, 'versionId'))
})
