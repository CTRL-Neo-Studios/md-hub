import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { nodeRoleSchema, requireSessionAccess } from '#layers/drive/server/utils/http'
import { createToken } from '#layers/drive/server/utils/tokens'

const body = z.object({ name: z.string(), maxRole: nodeRoleSchema, nodeId: z.uuid().nullish(), expiresAt: z.coerce.date().nullish() })

export default defineHandler(async (event) => {
	const a = await requireSessionAccess(event)
	return createToken(a, await readValidatedBody(event, body))
})
