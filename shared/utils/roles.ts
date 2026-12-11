import { createRoleChecker } from "#nuxt-cs-utils";
import type {User, UserRole} from "#shared/types/db";

export const { getRoleLevel, hasMinRole, hasRole, satisfies, isAuthenticated } = createRoleChecker<User, UserRole>({
	hierarchy: ['user', 'moderator', 'admin'] as const,
	getRole: (user) => user.role,
	getBanned: (user) => user.banned || false,
	getVerified: (user) => !!user.email && !!user.emailVerified,
	getAuthIndicator: (user) => !!user.id
})

/** Strictly higher role: nobody can act on a peer or a superior (or themselves). */
export const outranks = (user: User, target: User) => getRoleLevel(user.role) > getRoleLevel(target.role)
