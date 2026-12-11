import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { parentSchema, requireDriveAccess } from '#layers/drive/server/utils/http'
import { createDriveFolder } from '#layers/drive/server/utils/nodes'

// Folders only: files arrive through `files.post.ts`, notes through the Markdown app.
const body = z.object({ parentId: parentSchema, name: z.string() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	const { parentId, name } = await readValidatedBody(event, body)
	return createDriveFolder(a, parentId, name)
})
