import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { commentBodySchema, requireCaller, requireCommentAuthor, uuidParam } from '#layers/drive/server/utils/http'
import { createThread } from '#layers/drive/server/utils/comments'

// `anchor` is the app's JSON, kept as given (a few hundred bytes at most).
const body = z.object({
	anchor: z.record(z.string(), z.unknown()).refine(a => JSON.stringify(a).length <= 2000, 'Anchor too large'),
	quote: z.string().max(2000),
	body: commentBodySchema,
})

export default defineHandler(async (event) => {
	const caller = await requireCaller(event)
	const author = await requireCommentAuthor(event, caller)
	return createThread(caller, author, uuidParam(event, 'nodeId'), await readValidatedBody(event, body))
})
