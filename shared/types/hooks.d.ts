// In shared/ because the app type-checks server routes too (typed $fetch).
import type { User } from '#shared/types/db'

declare module '@nuxt/schema' {
	interface NuxtServerHooks {
		/** After a successful sign-in, before the session is set. `created` on the account's first sign-in. */
		'auth:signed-in': (payload: { user: User, created: boolean }) => void | Promise<void>
	}
}

export {}
