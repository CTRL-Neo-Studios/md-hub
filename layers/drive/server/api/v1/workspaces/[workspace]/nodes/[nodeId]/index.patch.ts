import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { parentSchema, requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { moveDriveNode, renameDriveNode } from '#layers/drive/server/utils/nodes'

const body = z.union([z.object({ name: z.string() }), z.object({ parentId: parentSchema })])

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	const nodeId = uuidParam(event, 'nodeId')
	const change = await readValidatedBody(event, body)
	return 'name' in change ? renameDriveNode(a, nodeId, change.name) : moveDriveNode(a, nodeId, change.parentId)
})
