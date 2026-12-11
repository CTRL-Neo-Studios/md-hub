import { useRuntimeConfig, useServerHooks } from 'nuxt/server'
import { claimInvites, createWorkspace } from '../utils/workspaces'

export default defineNitroPlugin(() => {
	useServerHooks().hook('auth:signed-in', async ({ user, created }) => {
		await claimInvites(user)
		if (created && useRuntimeConfig().drive.personalWorkspaces) {
			await createWorkspace(user, { name: `${user.username}'s files`, personal: true })
		}
	})
})
