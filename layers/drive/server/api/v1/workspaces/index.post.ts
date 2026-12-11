import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveUser } from '#layers/drive/server/utils/http'
import { createWorkspace } from '#layers/drive/server/utils/workspaces'

const body = z.object({ name: z.string(), slug: z.string().optional() })

export default defineHandler(async (event) => {
	const user = await requireDriveUser(event)
	return createWorkspace(user, await readValidatedBody(event, body))
})
