import { randomUUID } from 'node:crypto'
import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { personColors } from '#layers/drive/shared/utils/drive'
import { useServerAuth } from '#server/utils/core/useServerAuth'

// The name and colour a visitor without an account shows under in shared notes; kept in the sealed session cookie.
const body = z.object({ name: z.string().trim().min(1).max(40), color: z.enum(personColors) })

export default defineHandler(async (event) => {
	const { name, color } = await readValidatedBody(event, body)
	const session = await useServerAuth().getUserSession(event)
	const guest = { id: session.guest?.id ?? randomUUID(), name, color }
	await setUserSession(event, { guest })
	return guest
})
