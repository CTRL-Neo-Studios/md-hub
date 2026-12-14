import { defineHandler, readValidatedBody } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { editNote, editsSchema } from '#layers/md/server/utils/edits'

// Edits or suggestions in one change. Suggestions made through a token carry the token's name.
export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	const author = a.token ? { by: `token:${a.token.id}`, name: a.token.name } : { by: a.user.id, name: a.user.username }
	return editNote(a, uuidParam(event, 'nodeId'), await readValidatedBody(event, editsSchema), author)
})
