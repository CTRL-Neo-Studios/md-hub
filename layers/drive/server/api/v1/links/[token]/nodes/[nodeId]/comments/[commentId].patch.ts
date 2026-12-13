import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { commentBodySchema, requireCaller, requireCommentAuthor, uuidParam } from '#layers/drive/server/utils/http'
import { editComment } from '#layers/drive/server/utils/comments'

const body = z.object({ body: commentBodySchema })

export default defineHandler(async (event) => {
	const caller = await requireCaller(event)
	const author = await requireCommentAuthor(event, caller)
	await editComment(caller, author, uuidParam(event, 'nodeId'), uuidParam(event, 'commentId'), (await readValidatedBody(event, body)).body)
})
