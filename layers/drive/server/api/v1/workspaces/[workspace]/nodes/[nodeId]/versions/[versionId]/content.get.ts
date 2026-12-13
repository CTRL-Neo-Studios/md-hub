import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { readVersion } from '#layers/drive/server/utils/versions'

// Downloads, never renders: the bytes are whatever the file held.
export default defineHandler(async (event) => {
	const { data, mimeType } = await readVersion(await requireDriveAccess(event), uuidParam(event, 'nodeId'), uuidParam(event, 'versionId'))
	return new Response(data, {
		headers: { 'content-type': mimeType, 'content-disposition': 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
	})
})
