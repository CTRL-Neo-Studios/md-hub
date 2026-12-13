import { defineHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { renameWorkspace, setWorkspacePolicies } from '#layers/drive/server/utils/workspaces'

// `publish` is phase 7's.
const policies = z.object({ guestLinks: z.boolean(), anonymousEdit: z.boolean(), externalGuests: z.boolean() }).partial().strict()
const body = z.union([z.object({ name: z.string() }), z.object({ policies })])

export default defineHandler(async (event) => {
	const a = await requireDriveAccess(event)
	const input = await readValidatedBody(event, body)
	return 'name' in input ? renameWorkspace(a, input.name) : setWorkspacePolicies(a, input.policies)
})
