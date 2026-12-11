import { createError, defineHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { uploadDriveFile } from '#layers/drive/server/utils/nodes'

// Multipart form with one or more `files`; `?parent=<folder id>`, or the root without it.
const query = z.object({ parent: z.uuid().optional() })

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	const parentId = (await getValidatedQuery(event, query)).parent ?? null
	const files = (await event.req.formData()).getAll('files').filter((f): f is File => f instanceof File)
	if (!files.length) throw createError({ statusCode: 400, statusMessage: 'No files' })
	const created = []
	// One at a time, so a failure (name taken, limit reached) leaves the earlier files in place and reports which.
	for (const file of files) created.push(await uploadDriveFile(a, parentId, { name: file.name, type: file.type, data: new Uint8Array(await file.arrayBuffer()) }))
	return created
})
