import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { renameWorkspace } from '#layers/drive/server/utils/workspaces'

const body = z.object({ name: z.string() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return renameWorkspace(a, (await readValidatedBody(event, body)).name)
})
