import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { nodeRoleSchema, requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { setGrant } from '#layers/drive/server/utils/sharing'

const body = z.discriminatedUnion('subjectType', [
	z.object({ subjectType: z.literal('member'), userId: z.string(), role: nodeRoleSchema }),
	z.object({ subjectType: z.literal('all_members'), role: nodeRoleSchema }),
])

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return setGrant(a, uuidParam(event, 'nodeId'), await readValidatedBody(event, body))
})
