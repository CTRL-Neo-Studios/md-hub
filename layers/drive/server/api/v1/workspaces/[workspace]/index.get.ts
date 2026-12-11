import { defineHandler } from 'nuxt/server'
import { requireDriveAccess } from '#layers/drive/server/utils/http'

export default defineHandler(async (event) => {
	const { workspace, membership } = await requireDriveAccess(event)
	return { ...workspace, myRole: membership.role }
})
