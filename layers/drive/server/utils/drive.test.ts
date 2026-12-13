/// <reference types="bun" />
import { beforeEach, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'
import { useTestBlob, useTestDb } from '../../../../test/db'
import type { User } from '#shared/types/db'
import type { DriveAccess } from './access'
import { linkRoles, type NodeRole, type WorkspacePolicies, type WorkspaceRole } from '../../shared/utils/drive'

const { db, schema } = await useTestDb()
const blob = useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const access = await import('./access')
const nodes = await import('./nodes')
const sharing = await import('./sharing')
const ws = await import('./workspaces')
const comments = await import('./comments')

let seq = 0
async function newUser(verified = true): Promise<User> {
	const id = `u${++seq}`
	const [user] = await db.insert(schema.user).values({ id, username: id, email: `${id}@x.org`, emailVerified: verified }).returning()
	return user!
}
async function join(slug: string, user: User, role: WorkspaceRole) {
	const [w] = await db.select().from(schema.workspace).where(sql`${schema.workspace.slug} = ${slug}`)
	await db.insert(schema.membership).values({ workspaceId: w!.id, userId: user.id, role })
	return access.loadDriveAccess(user, slug)
}
const roleOf = async (a: DriveAccess, id: string) => (await access.nodeChain(a, id)).at(-1)?.role ?? null
const status = (p: Promise<unknown>) => p.then(() => 200, (e: { statusCode?: number }) => e.statusCode ?? 500)
const file = (name: string, size = 10) => ({ name, type: 'text/plain', data: new Uint8Array(size) })

let owner: User, ownerA: DriveAccess, slug: string
beforeEach(async () => {
	await db.execute(sql`truncate "workspace", "user" cascade`)
	blob.files.clear()
	owner = await newUser()
	slug = (await ws.createWorkspace(owner, { name: 'Acme' })).slug
	ownerA = await access.loadDriveAccess(owner, slug)
})

describe('resolving roles', () => {
	it('inherits down the tree, the highest grant wins, and admins own everything', async () => {
		const top = await nodes.createDriveFolder(ownerA, null, 'Top')
		const mid = await nodes.createDriveFolder(ownerA, top.id, 'Mid')
		const leaf = await nodes.uploadDriveFile(ownerA, mid.id, file('leaf.txt'))
		const bob = await newUser()
		const bobA = await join(slug, bob, 'member')
		const admin = await join(slug, await newUser(), 'admin')

		expect(await roleOf(bobA, leaf.id)).toBeNull()
		await sharing.setGrant(ownerA, top.id, { subjectType: 'member', userId: bob.id, role: 'viewer' })
		await sharing.setGrant(ownerA, mid.id, { subjectType: 'member', userId: bob.id, role: 'editor' })
		expect([await roleOf(bobA, top.id), await roleOf(bobA, mid.id), await roleOf(bobA, leaf.id)]).toEqual(['viewer', 'editor', 'editor'])
		// A lower grant further down does not lower the inherited role.
		await sharing.setGrant(ownerA, leaf.id, { subjectType: 'member', userId: bob.id, role: 'commenter' })
		expect(await roleOf(bobA, leaf.id)).toBe('editor')
		expect(await roleOf(admin, leaf.id)).toBe('owner')
	})

	it('"all members" reaches members but not guests; a guest sees only what is granted to them', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'Team')
		const other = await nodes.createDriveFolder(ownerA, null, 'Other')
		await sharing.setGrant(ownerA, folder.id, { subjectType: 'all_members', role: 'commenter' })
		const member = await join(slug, await newUser(), 'member')
		const guestUser = await newUser()
		const guest = await join(slug, guestUser, 'guest')
		expect(await roleOf(member, folder.id)).toBe('commenter')
		expect(await roleOf(guest, folder.id)).toBeNull()
		await sharing.setGrant(ownerA, other.id, { subjectType: 'member', userId: guestUser.id, role: 'viewer' })
		expect((await nodes.listDriveChildren(guest, null)).map(n => n.name)).toEqual(['Other'])
		expect((await nodes.listDriveChildren(member, null)).map(n => n.name)).toEqual(['Team'])
		expect(await status(ws.listMembers(guest))).toBe(403)
		expect(await status(nodes.createDriveFolder(guest, null, 'Mine'))).toBe(403)
	})

	it('a trashed folder hides everything inside it until restored', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'Old')
		const inner = await nodes.uploadDriveFile(ownerA, folder.id, file('a.txt'))
		await nodes.trashDriveNode(ownerA, folder.id)
		expect(await status(nodes.getDriveNode(ownerA, inner.id))).toBe(404)
		expect(await nodes.listDriveChildren(ownerA, null)).toEqual([])
		expect((await nodes.listDriveTrash(ownerA)).map(n => n.name)).toEqual(['Old'])
		await nodes.restoreDriveNode(ownerA, folder.id)
		expect((await nodes.getDriveNode(ownerA, inner.id)).path.map(p => p.name)).toEqual(['Old'])
	})
})

describe('workspace isolation', () => {
	it('a member of another workspace gets 404 on every node operation', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'Secret')
		const doc = await nodes.uploadDriveFile(ownerA, folder.id, file('s.txt'))
		await nodes.trashDriveNode(ownerA, (await nodes.uploadDriveFile(ownerA, null, file('t.txt'))).id)
		const [trashed] = await nodes.listDriveTrash(ownerA)
		const outsider = await newUser()
		const other = await access.loadDriveAccess(outsider, (await ws.createWorkspace(outsider, { name: 'Other' })).slug)
		expect(await status(access.loadDriveAccess(outsider, slug))).toBe(404)
		const grant = (await sharing.listGrants(ownerA, doc.id))[0]!

		const calls: Record<string, () => Promise<unknown>> = {
			get: () => nodes.getDriveNode(other, doc.id),
			list: () => nodes.listDriveChildren(other, folder.id),
			createIn: () => nodes.createDriveFolder(other, folder.id, 'x'),
			uploadIn: () => nodes.uploadDriveFile(other, folder.id, file('x')),
			download: () => nodes.requireDriveFile(other, doc.id),
			rename: () => nodes.renameDriveNode(other, doc.id, 'x'),
			moveOut: () => nodes.moveDriveNode(other, doc.id, null),
			trash: () => nodes.trashDriveNode(other, doc.id),
			restore: () => nodes.restoreDriveNode(other, trashed!.id),
			delete: () => nodes.deleteDriveNode(other, trashed!.id),
			grants: () => sharing.listGrants(other, doc.id),
			setGrant: () => sharing.setGrant(other, doc.id, { subjectType: 'all_members', role: 'editor' }),
			removeGrant: () => sharing.removeGrant(other, doc.id, grant.id),
		}
		for (const [name, call] of Object.entries(calls)) expect([name, await status(call())]).toEqual([name, 404])
		// Moving a node of one's own workspace into a foreign folder is refused the same way.
		const mine = await nodes.createDriveFolder(other, null, 'Mine')
		expect(await status(nodes.moveDriveNode(other, mine.id, folder.id))).toBe(404)
	})

	it('grants cannot name someone outside the workspace', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'F')
		const outsider = await newUser()
		expect(await status(sharing.setGrant(ownerA, folder.id, { subjectType: 'member', userId: outsider.id, role: 'viewer' }))).toBe(400)
	})
})

describe('nodes', () => {
	it('names are unique per folder, and a folder cannot move into itself', async () => {
		const a = await nodes.createDriveFolder(ownerA, null, 'A')
		const b = await nodes.createDriveFolder(ownerA, a.id, 'B')
		expect(await status(nodes.createDriveFolder(ownerA, null, 'A'))).toBe(409)
		expect(await status(nodes.moveDriveNode(ownerA, a.id, b.id))).toBe(400)
		expect(await status(nodes.moveDriveNode(ownerA, a.id, a.id))).toBe(400)
		await nodes.trashDriveNode(ownerA, a.id)
		await nodes.createDriveFolder(ownerA, null, 'A')
		expect(await status(nodes.restoreDriveNode(ownerA, a.id))).toBe(409)
	})

	it('viewers cannot change anything; editors cannot share or delete for good', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'F')
		const bob = await newUser()
		const bobA = await join(slug, bob, 'member')
		const set = (role: NodeRole) => sharing.setGrant(ownerA, folder.id, { subjectType: 'member', userId: bob.id, role })
		await set('viewer')
		expect(await status(nodes.renameDriveNode(bobA, folder.id, 'G'))).toBe(403)
		expect(await status(nodes.createDriveFolder(bobA, folder.id, 'sub'))).toBe(403)
		await set('editor')
		expect(await status(sharing.listGrants(bobA, folder.id))).toBe(403)
		await nodes.trashDriveNode(bobA, folder.id)
		expect(await status(nodes.deleteDriveNode(bobA, folder.id))).toBe(403)
	})

	it('shared with me lists a granted node whose folder the member cannot open', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'Private')
		const doc = await nodes.uploadDriveFile(ownerA, folder.id, file('shared.txt'))
		const bob = await newUser()
		const bobA = await join(slug, bob, 'member')
		await sharing.setGrant(ownerA, doc.id, { subjectType: 'member', userId: bob.id, role: 'viewer' })
		expect((await nodes.listDriveShared(bobA)).map(n => [n.name, n.myRole])).toEqual([['shared.txt', 'viewer']])
		expect((await nodes.getDriveNode(bobA, doc.id)).path).toEqual([])
		await sharing.setGrant(ownerA, folder.id, { subjectType: 'member', userId: bob.id, role: 'viewer' })
		expect(await nodes.listDriveShared(bobA)).toEqual([])
	})
})

describe('storage', () => {
	it('uploads count against the limit, and deleting for good gives the space and the bytes back', async () => {
		await ws.setWorkspaceLimits(ownerA.workspace.id, { storageBytes: 100 })
		const folder = await nodes.createDriveFolder(ownerA, null, 'F')
		const one = await nodes.uploadDriveFile(ownerA, folder.id, file('one', 60))
		expect(blob.files.has(access.nodeBlobKey(ownerA.workspace.id, one.id))).toBe(true)
		expect(await status(nodes.uploadDriveFile(ownerA, folder.id, file('two', 60)))).toBe(413)
		expect(await status(nodes.uploadDriveFile(ownerA, folder.id, file('one', 10)))).toBe(409)
		const used = async () => (await db.query.workspace.findFirst({ where: (w, { eq }) => eq(w.id, ownerA.workspace.id) }))!.storageBytes
		expect(await used()).toBe(60)
		await nodes.trashDriveNode(ownerA, folder.id)
		await nodes.deleteDriveNode(ownerA, folder.id)
		expect(await used()).toBe(0)
		expect(blob.files.size).toBe(0)
		await nodes.uploadDriveFile(ownerA, null, file('two', 60))
	})

	it('deleting a workspace leaves no rows and no bytes', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'F')
		await nodes.uploadDriveFile(ownerA, folder.id, file('a'))
		await join(slug, await newUser(), 'member')
		await ws.addMember(ownerA, 'nobody@x.org', 'member')
		await ws.deleteWorkspace(ownerA)
		for (const table of ['workspace', 'membership', 'invite', 'node', 'grant'])
			expect([table, (await db.execute(sql.raw(`select count(*)::int as n from "${table}"`))).rows[0]]).toEqual([table, { n: 0 }])
		expect(blob.files.size).toBe(0)
	})
})

describe('share links', () => {
	const setPolicies = async (policies: WorkspacePolicies) => {
		await ws.setWorkspacePolicies(ownerA, policies)
		ownerA = await access.loadDriveAccess(owner, slug)
	}
	const viaLink = async (token: string, user: User | undefined, nodeId: string) => {
		const caller = await access.resolveLink(token, user)
		return caller && ((await access.nodeChain(caller, nodeId)).at(-1)?.role ?? null)
	}

	it('gives the role the policy allows, by caller and by link role, on the node and below', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'Shared')
		const inner = await nodes.uploadDriveFile(ownerA, folder.id, file('inner.txt'))
		const outsider = await newUser()
		const memberUser = await newUser()
		await join(slug, memberUser, 'member')
		await setPolicies({ guestLinks: true })
		const rows = []
		for (const anonymousEdit of [false, true]) {
			await setPolicies({ anonymousEdit })
			for (const role of linkRoles) {
				const { token } = await sharing.createLink(ownerA, folder.id, { role })
				rows.push([anonymousEdit, role, ...await Promise.all([undefined, outsider, memberUser].map(u => viaLink(token, u, inner.id)))])
			}
		}
		// Columns: anonymousEdit, link role, then the role of an anonymous visitor, a signed-in outsider and a member.
		expect(rows).toEqual([
			[false, 'viewer', 'viewer', 'viewer', 'viewer'],
			[false, 'commenter', 'viewer', 'commenter', 'commenter'],
			[false, 'editor', 'viewer', 'editor', 'editor'],
			[true, 'viewer', 'viewer', 'viewer', 'viewer'],
			[true, 'commenter', 'commenter', 'commenter', 'commenter'],
			[true, 'editor', 'editor', 'editor', 'editor'],
		])
		// A member keeps a higher role of their own; nothing outside the link's node is reached.
		await sharing.setGrant(ownerA, folder.id, { subjectType: 'member', userId: memberUser.id, role: 'editor' })
		const { token } = await sharing.createLink(ownerA, folder.id, { role: 'viewer' })
		expect(await viaLink(token, memberUser, inner.id)).toBe('editor')
		const sibling = await nodes.createDriveFolder(ownerA, null, 'Sibling')
		expect(await viaLink(token, outsider, sibling.id)).toBeNull()
	})

	it('reaches only its own workspace and subtree', async () => {
		await setPolicies({ guestLinks: true })
		const folder = await nodes.createDriveFolder(ownerA, null, 'In')
		const inside = await nodes.uploadDriveFile(ownerA, folder.id, file('inside.txt'))
		const outside = await nodes.uploadDriveFile(ownerA, null, file('outside.txt'))
		const caller = (await access.resolveLink((await sharing.createLink(ownerA, folder.id, { role: 'editor' })).token))!
		const outsider = await newUser()
		const other = await access.loadDriveAccess(outsider, (await ws.createWorkspace(outsider, { name: 'Other' })).slug)
		const foreign = await nodes.uploadDriveFile(other, null, file('foreign.txt'))
		expect(await status(nodes.getDriveNode(caller, foreign.id))).toBe(404)
		expect(await status(nodes.getDriveNode(caller, outside.id))).toBe(404)
		expect((await nodes.listDriveChildren(caller, null)).map(n => n.name)).toEqual(['In'])
		expect((await nodes.listDriveFiles(caller, 'text/plain')).map(f => f.name)).toEqual(['inside.txt'])
		expect((await nodes.getDriveNode(caller, inside.id)).path.map(p => p.name)).toEqual(['In'])
	})

	it('stops working when revoked, expired or switched off; creating one needs owner and the policy', async () => {
		const folder = await nodes.createDriveFolder(ownerA, null, 'F')
		expect(await status(sharing.createLink(ownerA, folder.id, { role: 'viewer' }))).toBe(403)
		await setPolicies({ guestLinks: true })
		const revoked = await sharing.createLink(ownerA, folder.id, { role: 'viewer' })
		const expired = await sharing.createLink(ownerA, folder.id, { role: 'viewer', expiresAt: new Date(Date.now() + 60_000) })
		const kept = await sharing.createLink(ownerA, folder.id, { role: 'viewer' })
		expect(await status(sharing.createLink(ownerA, folder.id, { role: 'viewer', expiresAt: new Date(Date.now() - 1) }))).toBe(400)
		expect(await access.resolveLink(revoked.token)).not.toBeNull()

		await sharing.revokeLink(ownerA, folder.id, revoked.id)
		await db.update(schema.linkShare).set({ expiresAt: new Date(Date.now() - 1000) }).where(sql`${schema.linkShare.id} = ${expired.id}`)
		expect(await access.resolveLink(revoked.token)).toBeNull()
		expect(await access.resolveLink(expired.token)).toBeNull()
		expect(await access.resolveLink(kept.token)).not.toBeNull()
		expect((await sharing.listLinks(ownerA, folder.id)).map(l => l.id).sort()).toEqual([expired.id, kept.id].sort())
		await setPolicies({ guestLinks: false })
		expect(await access.resolveLink(kept.token)).toBeNull()
		expect(await access.resolveLink('not a token')).toBeNull()

		await setPolicies({ guestLinks: true })
		const bob = await newUser()
		const bobA = await join(slug, bob, 'member')
		await sharing.setGrant(ownerA, folder.id, { subjectType: 'member', userId: bob.id, role: 'editor' })
		expect(await status(sharing.createLink(bobA, folder.id, { role: 'viewer' }))).toBe(403)
	})

	it('outsiders join as guest members only with the externalGuests policy', async () => {
		const outsider = await newUser()
		expect(await status(ws.addMember(ownerA, outsider.email, 'guest'))).toBe(403)
		await setPolicies({ externalGuests: true })
		expect(await ws.addMember(ownerA, outsider.email, 'guest')).toEqual({ added: 'member' })
	})
})

describe('comments', () => {
	const anchor = { start: 1, end: 2 }
	const asAuthor = (u: User) => ({ kind: 'user' as const, id: u.id, name: u.username })

	it('viewers read, commenters write, people edit their own, editors delete anyone\'s', async () => {
		const note = await nodes.uploadDriveFile(ownerA, null, file('n.md'))
		const [viewer, commenter, editor] = [await newUser(), await newUser(), await newUser()]
		const grant = async (u: User, role: NodeRole) => {
			const a = await join(slug, u, 'member')
			await sharing.setGrant(ownerA, note.id, { subjectType: 'member', userId: u.id, role })
			return a
		}
		const viewerA = await grant(viewer, 'viewer')
		const commenterA = await grant(commenter, 'commenter')
		const editorA = await grant(editor, 'editor')

		expect(await status(comments.createThread(viewerA, asAuthor(viewer), note.id, { anchor, quote: 'q', body: 'no' }))).toBe(403)
		const { id: threadId } = await comments.createThread(commenterA, asAuthor(commenter), note.id, { anchor, quote: 'q', body: 'first' })
		await comments.replyToThread(editorA, asAuthor(editor), note.id, threadId, 'second')
		const [thread] = await comments.listThreads(viewerA, note.id)
		expect(thread!.comments.map(c => [c.author.name, c.body])).toEqual([[commenter.username, 'first'], [editor.username, 'second']])
		expect(thread!.anchor).toEqual(anchor)
		const [first, second] = thread!.comments

		// Nobody edits someone else's comment, whatever their role; the owner of the node included.
		expect(await status(comments.editComment(editorA, asAuthor(editor), note.id, first!.id, 'hijacked'))).toBe(403)
		expect(await status(comments.editComment(ownerA, asAuthor(owner), note.id, first!.id, 'hijacked'))).toBe(403)
		expect(await status(comments.deleteComment(commenterA, asAuthor(commenter), note.id, second!.id))).toBe(403)
		await comments.editComment(commenterA, asAuthor(commenter), note.id, first!.id, 'first, edited')
		expect((await comments.listThreads(viewerA, note.id))[0]!.comments[0]).toMatchObject({ body: 'first, edited', editedAt: expect.any(String) })

		await comments.resolveThread(commenterA, asAuthor(commenter), note.id, threadId, true)
		expect((await comments.listThreads(viewerA, note.id))[0]).toMatchObject({ resolvedBy: commenter.username, resolvedAt: expect.any(String) })
		expect(await status(comments.resolveThread(viewerA, asAuthor(viewer), note.id, threadId, false))).toBe(403)

		// The last comment deleted takes the thread with it.
		await comments.deleteComment(editorA, asAuthor(editor), note.id, first!.id)
		await comments.deleteComment(editorA, asAuthor(editor), note.id, second!.id)
		expect(await comments.listThreads(viewerA, note.id)).toEqual([])
	})

	it('a guest through a link comments under the name in their session, and threads stay with their node', async () => {
		await ws.setWorkspacePolicies(ownerA, { guestLinks: true, anonymousEdit: true })
		ownerA = await access.loadDriveAccess(owner, slug)
		const note = await nodes.uploadDriveFile(ownerA, null, file('n.md'))
		const other = await nodes.uploadDriveFile(ownerA, null, file('other.md'))
		const guest = (await access.resolveLink((await sharing.createLink(ownerA, note.id, { role: 'commenter' })).token))!
		const visitor = { kind: 'guest' as const, id: 'g1', name: 'Visitor' }
		const { id: threadId } = await comments.createThread(guest, visitor, note.id, { anchor, quote: 'q', body: 'hello' })
		expect((await comments.listThreads(ownerA, note.id))[0]!.author).toEqual(visitor)
		// Another visitor's session has another id: same name, not the same author.
		const [own] = (await comments.listThreads(guest, note.id))[0]!.comments
		expect(await status(comments.editComment(guest, { ...visitor, id: 'g2' }, note.id, own!.id, 'x'))).toBe(403)
		// A thread is reached only through its own node, and the link reaches only its node.
		expect(await status(comments.replyToThread(ownerA, asAuthor(owner), other.id, threadId, 'x'))).toBe(404)
		expect(await status(comments.listThreads(guest, other.id))).toBe(404)
	})
})

describe('members', () => {
	it('adds verified accounts, invites everyone else, and counts both against the limit', async () => {
		const verified = await newUser(true)
		const unverified = await newUser(false)
		expect(await ws.addMember(ownerA, verified.email, 'member')).toEqual({ added: 'member' })
		expect(await ws.addMember(ownerA, unverified.email, 'member')).toEqual({ added: 'invite' })
		await ws.setWorkspaceLimits(ownerA.workspace.id, { members: 3 })
		ownerA = await access.loadDriveAccess(owner, slug)
		expect(await status(ws.addMember(ownerA, 'new@x.org', 'member'))).toBe(413)

		await ws.claimInvites(unverified)
		expect(await status(access.loadDriveAccess(unverified, slug))).toBe(404)
		await db.update(schema.user).set({ emailVerified: true }).where(sql`${schema.user.id} = ${unverified.id}`)
		await ws.claimInvites({ ...unverified, emailVerified: true })
		expect((await access.loadDriveAccess(unverified, slug)).membership.role).toBe('member')
	})

	it('admins cannot touch owners, the last owner stays, and a removed member loses their grants', async () => {
		const adminUser = await newUser()
		const admin = await join(slug, adminUser, 'admin')
		expect(await status(ws.changeMemberRole(admin, owner.id, 'member'))).toBe(403)
		expect(await status(ws.addMember(admin, 'x@x.org', 'owner'))).toBe(403)
		expect(await status(ws.removeMember(ownerA, owner.id))).toBe(409)
		expect(await status(ws.changeMemberRole(ownerA, owner.id, 'admin'))).toBe(409)

		const bob = await newUser()
		const bobA = await join(slug, bob, 'member')
		const folder = await nodes.createDriveFolder(bobA, null, 'Bob')
		await ws.removeMember(admin, bob.id)
		expect(await sharing.listGrants(ownerA, folder.id)).toEqual([])
	})
})
