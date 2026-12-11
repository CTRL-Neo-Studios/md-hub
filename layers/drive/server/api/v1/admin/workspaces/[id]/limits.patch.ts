import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { useServerAuth } from '#server/utils/core/useServerAuth'
import { uuidParam } from '#layers/drive/server/utils/http'
import { setWorkspaceLimits } from '#layers/drive/server/utils/workspaces'

// How a host plugs in its own billing: set a workspace's limits; null removes one.
const body = z.object({
	storageBytes: z.number().int().nonnegative().nullable(),
	members: z.number().int().positive().nullable(),
})

export default defineHandler(async (event) => {
	await useServerAuth().requireUser(event, { minRole: 'admin' })
	return setWorkspaceLimits(uuidParam(event, 'id'), await readValidatedBody(event, body))
})
