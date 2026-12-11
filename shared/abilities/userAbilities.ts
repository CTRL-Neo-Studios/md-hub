import { defineAbility } from "nuxt-authorization/utils";
import type {User} from "#shared/types/db";
import {hasMinRole, outranks, satisfies} from "../utils/roles";

export function userAbilities() {
	return {
		listUsers: defineAbility((user: User) => {
			return satisfies(user, { minRole: 'admin' })
		}),

		getUser: defineAbility((user: User) => {
			return satisfies(user)
		}),

		editUser: defineAbility((user: User, targetUser?: User) => {
			if (!targetUser) return false;
			return satisfies(user, { minRole: 'admin' }) || user.id === targetUser.id
		}),

		deleteUser: defineAbility((user: User, targetUser?: User) => {
			if (!targetUser) return false;
			return satisfies(user, { minRole: 'admin' }) && user.id !== targetUser.id
		}),

		promoteUser: defineAbility((user: User, targetUser?: User) => {
			if (!targetUser) return false;
			return satisfies(user, { minRole: 'moderator' }) && targetUser.role === 'user'
		}),

		demoteUser: defineAbility((user: User, targetUser?: User) => {
			if (!targetUser) return false;
			return satisfies(user, { minRole: 'moderator' }) && hasMinRole(targetUser, 'moderator') && outranks(user, targetUser)
		}),

		banUser: defineAbility((user: User, targetUser?: User) => {
			if (!targetUser) return false;
			return satisfies(user, { minRole: 'moderator' }) && outranks(user, targetUser)
		}),

		unbanUser: defineAbility((user: User, targetUser?: User) => {
			if (!targetUser) return false;
			return satisfies(user, { minRole: 'moderator' }) && outranks(user, targetUser)
		})
	}
}
