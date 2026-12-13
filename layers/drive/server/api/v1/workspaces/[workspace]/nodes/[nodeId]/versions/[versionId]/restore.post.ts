import { defineHandler } from 'nuxt/server'
import { requireAuthor, requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { restoreVersion } from '#layers/drive/server/utils/versions'

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	await restoreVersion(a, await requireAuthor(event, a), uuidParam(event, 'nodeId'), uuidParam(event, 'versionId'))
})
