import { defineHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { listDriveChildren } from '#layers/drive/server/utils/nodes'

// `?parent=<folder id>`; without it, the workspace root.
const query = z.object({ parent: z.uuid().optional() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return listDriveChildren(a, (await getValidatedQuery(event, query)).parent ?? null)
})
