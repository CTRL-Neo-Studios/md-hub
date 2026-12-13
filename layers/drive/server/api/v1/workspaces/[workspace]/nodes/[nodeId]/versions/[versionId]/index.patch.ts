import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { renameVersion } from '#layers/drive/server/utils/versions'

const body = z.object({ label: z.string() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return renameVersion(a, uuidParam(event, 'nodeId'), uuidParam(event, 'versionId'), (await readValidatedBody(event, body)).label)
})
