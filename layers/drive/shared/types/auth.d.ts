import type { GuestIdentity } from '../utils/drive'

declare module '#auth-utils' {
	interface UserSession {
		/** Set when a visitor without an account opens a share link and gives a name. */
		guest?: GuestIdentity
	}
}

export {}
