import { defineHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { requireLinkAccess } from '#layers/drive/server/utils/http'
import { listDriveFiles } from '#layers/drive/server/utils/nodes'

// As `/workspaces/<slug>/files`: the files of a type that the link reaches.
const query = z.object({ type: z.string().min(1) })

export default defineHandler(async (event) => {
	const caller = await requireLinkAccess(event)
	return listDriveFiles(caller, (await getValidatedQuery(event, query)).type)
})
