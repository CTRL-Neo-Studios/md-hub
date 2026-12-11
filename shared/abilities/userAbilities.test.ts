/// <reference types="bun" />
import { describe, expect, it } from 'bun:test'
import { allows } from 'nuxt-authorization/utils'
import type { User } from '#shared/types/db'
import { userAbilities } from './userAbilities'

const user = (role: User['role'], extra: Partial<User> = {}) => ({ id: role, role, email: `${role}@x`, emailVerified: true, banned: false, ...extra }) as User
const roles = ['user', 'moderator', 'admin'] as const
const { banUser, unbanUser, demoteUser } = userAbilities()

describe('moderation needs a strictly higher role', () => {
	for (const ability of [banUser, unbanUser]) {
		it(`${ability === banUser ? 'ban' : 'unban'}: only a moderator or admin, over someone below them`, async () => {
			for (const actor of roles) for (const target of roles) {
				const expected = actor !== 'user' && roles.indexOf(actor) > roles.indexOf(target)
				expect(await allows(ability, user(actor), user(target, { id: 'other' }))).toBe(expected)
			}
		})
	}

	it('demote: an admin demotes a moderator; nobody demotes an admin or a peer', async () => {
		expect(await allows(demoteUser, user('admin'), user('moderator'))).toBe(true)
		expect(await allows(demoteUser, user('admin'), user('moderator', { banned: true }))).toBe(true)
		expect(await allows(demoteUser, user('moderator'), user('admin'))).toBe(false)
		expect(await allows(demoteUser, user('moderator'), user('moderator', { id: 'other' }))).toBe(false)
		expect(await allows(demoteUser, user('admin'), user('admin', { id: 'other' }))).toBe(false)
		expect(await allows(demoteUser, user('admin'), user('user'))).toBe(false)
	})

	it('a banned moderator can do nothing', async () => {
		expect(await allows(banUser, user('moderator', { banned: true }), user('user'))).toBe(false)
	})
})
