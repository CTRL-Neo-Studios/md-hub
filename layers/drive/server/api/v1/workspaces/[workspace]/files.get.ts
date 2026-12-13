import { defineHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { listDriveFiles } from '#layers/drive/server/utils/nodes'

// `?type=text/markdown` for one type, `?type=image/` for a family: every such file the caller can see.
const query = z.object({ type: z.string().min(1) })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return listDriveFiles(a, (await getValidatedQuery(event, query)).type)
})
