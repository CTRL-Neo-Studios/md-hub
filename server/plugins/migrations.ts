import { dirname } from 'node:path'
import type { ResolvedHubConfig } from '@nuxthub/core'
import { applyDatabaseMigrations } from '@nuxthub/core/db'
import { db } from '@nuxthub/db'

// NuxtHub migrates only in dev and at build time; a self-hosted server first meets its database when it starts.
export default defineNitroPlugin(async () => {
	if (import.meta.dev) return
	// Runtime config types `hub.blob` as boolean; at runtime it is the resolved config (here `false`).
	const hub = useRuntimeConfig().hub as ResolvedHubConfig
	// The build copies migrations next to the server entry (`.output/server/db/migrations`), which is what was started.
	const dir = dirname(process.argv[1]!)
	// Nitro holds requests until async plugins finish; a failure stops the server.
	if (await applyDatabaseMigrations({ ...hub, dir }, db) === false) {
		throw new Error('Database migrations failed')
	}
})
