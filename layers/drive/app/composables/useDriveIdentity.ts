import type { GuestIdentity } from '#layers/drive/shared/utils/drive'
import { useAuthSession } from '~/composables/core/useAuthSession'

/**
 * Who the visitor shows as in an open file: their account, or the name a visitor without one picked (null until then);
 * and signing in, which comes back to this page.
 */
export function useDriveIdentity() {
	const auth = useAuthSession()
	const { session } = useUserSession()
	const route = useRoute()
	const me = computed<GuestIdentity | null>(() => {
		const user = auth.user.value
		return user ? { id: user.id, name: user.username, color: colorOf(user.id) } : session.value?.guest ?? null
	})
	const signedIn = computed(() => !!auth.user.value)
	const signIn = () => navigateTo(`/api/v1/auth/oidc?redirect=${encodeURIComponent(route.fullPath)}`, { external: true })
	return { me, signedIn, signIn }
}
