import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { createLink } from '#layers/drive/server/utils/sharing'

const body = z.object({ role: z.enum(['viewer', 'commenter', 'editor']), expiresAt: z.coerce.date().nullish() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return createLink(a, uuidParam(event, 'nodeId'), await readValidatedBody(event, body))
})
