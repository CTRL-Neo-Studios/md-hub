import { defineHandler } from 'nuxt/server'
import { requireLinkAccess } from '#layers/drive/server/utils/http'
import { getDriveNode } from '#layers/drive/server/utils/nodes'

// What a share link opens (`SharedView`): its node, with the caller's role there.
export default defineHandler(async (event) => {
	const caller = await requireLinkAccess(event)
	return { workspaceName: caller.workspace.name, node: (await getDriveNode(caller, caller.link!.nodeId)).node }
})
