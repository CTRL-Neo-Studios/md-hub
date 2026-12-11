import { defineHandler } from 'nuxt/server'
import { useServerAuth } from '#server/utils/core/useServerAuth'
import { listAllWorkspaces } from '#layers/drive/server/utils/workspaces'

// Instance admins manage workspaces, not their content: this lists names and usage only.
export default defineHandler(async (event) => {
	await useServerAuth().requireUser(event, { minRole: 'admin' })
	return listAllWorkspaces()
})
