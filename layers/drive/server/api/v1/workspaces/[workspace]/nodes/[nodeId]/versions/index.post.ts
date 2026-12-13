import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireAuthor, requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { createNamedVersion } from '#layers/drive/server/utils/versions'

const body = z.object({ label: z.string() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return createNamedVersion(a, await requireAuthor(event, a), uuidParam(event, 'nodeId'), (await readValidatedBody(event, body)).label)
})
