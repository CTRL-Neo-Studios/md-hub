/// <reference types="bun" />
import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { sql } from 'drizzle-orm'
import type { RequestEvent } from 'nuxt/server'
import { useTestBlob, useTestDb } from '../../../../test/db'
import type { User } from '#shared/types/db'
import type { DriveAccess } from './access'

const { db, schema } = await useTestDb()
useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const access = await import('./access')
const nodes = await import('./nodes')
const sharing = await import('./sharing')
const ws = await import('./workspaces')
const tokens = await import('./tokens')
// No session in these requests: only the bearer token counts.
mock.module('#server/utils/core/useServerAuth', () => ({ useServerAuth: () => ({ getUser: async () => undefined, getUserSession: async () => ({}) }) }))
const http = await import('./http')

let seq = 0
async function newUser(): Promise<User> {
	const id = `t${++seq}`
	const [user] = await db.insert(schema.user).values({ id, username: id, email: `${id}@x.org`, emailVerified: true }).returning()
	return user!
}
const status = (p: Promise<unknown>) => p.then(() => 200, (e: { statusCode?: number }) => e.statusCode ?? 500)
const roleOf = async (a: DriveAccess, id: string) => (await access.nodeChain(a, id)).at(-1)?.role ?? null
/** A request to a `[workspace]` route with this bearer token. */
const request = (slug: string, secret: string) =>
	({ req: new Request('http://x/', { headers: { authorization: `Bearer ${secret}` } }), context: { params: { workspace: slug } } }) as unknown as RequestEvent

let owner: User, member: User, ownerA: DriveAccess, memberA: DriveAccess, slug: string
beforeEach(async () => {
	await db.execute(sql`truncate "workspace", "user" cascade`)
	tokens.tokenLimits.requestsPerMinute = 60
	owner = await newUser()
	member = await newUser()
	slug = (await ws.createWorkspace(owner, { name: 'Acme' })).slug
	ownerA = await access.loadDriveAccess(owner, slug)
	await ws.addMember(ownerA, member.email, 'member')
	memberA = await access.loadDriveAccess(member, slug)
})

describe('api tokens', () => {
	it('act as their member, never above the token\'s role or the member\'s', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'Docs')
		await sharing.setGrant(ownerA, folder.id, { subjectType: 'member', userId: member.id, role: 'commenter' })
		const asViewer = (await tokens.resolveToken((await tokens.createToken(ownerA, { name: 'reader', maxRole: 'viewer' })).secret))!
		expect(await roleOf(asViewer, folder.id)).toBe('viewer')
		expect(await status(access.requireNodeRole(asViewer, folder.id, 'editor'))).toBe(403)
		expect((await nodes.listDriveChildren(asViewer, null)).map(n => n.myRole)).toEqual(['viewer'])
		// The member is a commenter: an editor token does not change that.
		const asEditor = (await tokens.resolveToken((await tokens.createToken(memberA, { name: 'bot', maxRole: 'editor' })).secret))!
		expect(await roleOf(asEditor, folder.id)).toBe('commenter')
		// Tokens work on nodes, not on running the workspace.
		expect(await status(ws.renameWorkspace((await tokens.resolveToken((await tokens.createToken(ownerA, { name: 'all', maxRole: 'owner' })).secret))!, 'X'))).toBe(403)
	})

	it('a subtree token sees only its node and below', async () => {
		const inside = await nodes.createDriveFolder(ownerA, null, 'Inside')
		const outside = await nodes.createDriveFolder(ownerA, null, 'Outside')
		const note = await nodes.uploadDriveFile(ownerA, inside.id, { name: 'n.md', type: 'text/markdown', data: new Uint8Array() })
		await nodes.uploadDriveFile(ownerA, outside.id, { name: 'o.md', type: 'text/markdown', data: new Uint8Array() })
		const a = (await tokens.resolveToken((await tokens.createToken(ownerA, { name: 'scoped', maxRole: 'editor', nodeId: inside.id })).secret))!
		expect(await roleOf(a, note.id)).toBe('editor')
		expect(await status(access.requireNodeRole(a, outside.id, 'viewer'))).toBe(404)
		expect((await nodes.listDriveChildren(a, null)).map(n => n.name)).toEqual(['Inside'])
		expect((await nodes.listDriveFiles(a, 'text/markdown')).map(f => f.name)).toEqual(['n.md'])
		expect(await status(nodes.createDriveFolder(a, null, 'Root'))).toBe(403)
		expect(await status(nodes.createDriveFolder(a, outside.id, 'Sub'))).toBe(404)
	})

	it('revoked, expired and departed tokens stop working; another workspace answers 404', async () => {
		const { id, secret } = await tokens.createToken(memberA, { name: 'bot', maxRole: 'editor' })
		expect((await http.requireDriveAccess(request(slug, secret))).token?.name).toBe('bot')
		const other = (await ws.createWorkspace(member, { name: 'Other' })).slug
		expect(await status(http.requireDriveAccess(request(other, secret)))).toBe(404)
		expect(await status(http.requireDriveAccess(request(slug, 'mdh_nonsense')))).toBe(401)

		await db.update(schema.apiToken).set({ expiresAt: new Date(Date.now() - 1000) })
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(401)
		await db.update(schema.apiToken).set({ expiresAt: null })
		await ws.removeMember(memberA, member.id)
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(401)
		await ws.addMember(ownerA, member.email, 'member')
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(200)
		await tokens.revokeToken(memberA, id)
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(401)
		expect(await tokens.listTokens(memberA)).toEqual([])
	})

	it('caps requests per minute, and only its member sees or revokes it', async () => {
		tokens.tokenLimits.requestsPerMinute = 2
		const { id, secret } = await tokens.createToken(memberA, { name: 'bot', maxRole: 'viewer' })
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(200)
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(200)
		expect(await status(http.requireDriveAccess(request(slug, secret)))).toBe(429)
		expect(await tokens.listTokens(ownerA)).toEqual([])
		expect(await status(tokens.revokeToken(ownerA, id))).toBe(404)
		expect((await tokens.listTokens(memberA)).map(t => [t.name, !!t.lastUsedAt])).toEqual([['bot', true]])
	})
})
