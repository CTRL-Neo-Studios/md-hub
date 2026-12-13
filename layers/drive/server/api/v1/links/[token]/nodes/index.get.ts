import { defineHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { requireLinkAccess } from '#layers/drive/server/utils/http'
import { listDriveChildren } from '#layers/drive/server/utils/nodes'

const query = z.object({ parent: z.uuid() })

export default defineHandler(async (event) => {
	const caller = await requireLinkAccess(event)
	return listDriveChildren(caller, (await getValidatedQuery(event, query)).parent)
})
