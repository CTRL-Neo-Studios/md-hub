import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { commentBodySchema, requireCaller, requireCommentAuthor, uuidParam } from '#layers/drive/server/utils/http'
import { replyToThread } from '#layers/drive/server/utils/comments'

const body = z.object({ body: commentBodySchema })

export default defineHandler(async (event) => {
	const caller = await requireCaller(event)
	const author = await requireCommentAuthor(event, caller)
	return replyToThread(caller, author, uuidParam(event, 'nodeId'), uuidParam(event, 'threadId'), (await readValidatedBody(event, body)).body)
})
