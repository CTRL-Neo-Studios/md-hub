import { defineHandler, getRouterParam, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess, workspaceRoleSchema } from '#layers/drive/server/utils/http'
import { changeMemberRole } from '#layers/drive/server/utils/workspaces'

const body = z.object({ role: workspaceRoleSchema })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	await changeMemberRole(a, getRouterParam(event, 'userId')!, (await readValidatedBody(event, body)).role)
})
