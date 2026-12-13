import { defineHandler } from 'nuxt/server'
import { requireAuthor, requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { publishNode } from '#layers/drive/server/utils/publications'
import { noteAttachments } from '#layers/md/server/utils/publish'

// Publishes the note as it is now, or republishes it.
export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	return publishNode(a, await requireAuthor(event, a), uuidParam(event, 'nodeId'), data => noteAttachments(a, new TextDecoder().decode(data)))
})
