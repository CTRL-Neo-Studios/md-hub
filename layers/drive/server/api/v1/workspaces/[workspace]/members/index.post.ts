import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess, workspaceRoleSchema } from '#layers/drive/server/utils/http'
import { addMember } from '#layers/drive/server/utils/workspaces'

const body = z.object({ email: z.email(), role: workspaceRoleSchema })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	const { email, role } = await readValidatedBody(event, body)
	return addMember(a, email, role)
})
