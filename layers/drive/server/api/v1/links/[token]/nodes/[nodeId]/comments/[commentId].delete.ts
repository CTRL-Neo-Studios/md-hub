import { defineHandler } from 'nuxt/server'
import { requireCaller, requireAuthor, uuidParam } from '#layers/drive/server/utils/http'
import { deleteComment } from '#layers/drive/server/utils/comments'

export default defineHandler(async (event) => {
	const caller = await requireCaller(event)
	const author = await requireAuthor(event, caller)
	await deleteComment(caller, author, uuidParam(event, 'nodeId'), uuidParam(event, 'commentId'))
})
