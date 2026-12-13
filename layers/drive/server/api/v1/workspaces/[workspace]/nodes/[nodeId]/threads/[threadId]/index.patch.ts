import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireCaller, requireCommentAuthor, uuidParam } from '#layers/drive/server/utils/http'
import { resolveThread } from '#layers/drive/server/utils/comments'

const body = z.object({ resolved: z.boolean() })

export default defineHandler(async (event) => {
	const caller = await requireCaller(event)
	const author = await requireCommentAuthor(event, caller)
	const { resolved } = await readValidatedBody(event, body)
	await resolveThread(caller, author, uuidParam(event, 'nodeId'), uuidParam(event, 'threadId'), resolved)
})
