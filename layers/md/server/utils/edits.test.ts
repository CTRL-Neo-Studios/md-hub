/// <reference types="bun" />
import { beforeEach, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'
import { useTestBlob, useTestDb } from '../../../../test/db'
import type { User } from '#shared/types/db'
import { createAnchor, resolveAnchor } from '../../shared/anchors'
import { cleanText, listSuggestions, marksOf, review } from '../../shared/suggestions'

const { db, schema } = await useTestDb()
useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const { loadDriveAccess } = await import('../../../drive/server/utils/access')
const { uploadDriveFile } = await import('../../../drive/server/utils/nodes')
const { setGrant } = await import('../../../drive/server/utils/sharing')
const { addMember, createWorkspace } = await import('../../../drive/server/utils/workspaces')
const { useRooms } = await import('../../../drive/server/utils/rooms')
const { createToken, resolveToken } = await import('../../../drive/server/utils/tokens')
const { editNote, readNote } = await import('./edits')
await import('../../../../test/md')

const status = (p: Promise<unknown>) => p.then(() => 200, (e: { statusCode?: number }) => e.statusCode ?? 500)
let seq = 0
async function newUser(): Promise<User> {
	const id = `e${++seq}`
	return (await db.insert(schema.user).values({ id, username: id, email: `${id}@x.org`, emailVerified: true }).returning())[0]!
}

const BASE = '# Plan\n\nThe quick brown fox.\n\n## Notes\n\nKeep this sentence.\n'
let owner: User, a: Awaited<ReturnType<typeof loadDriveAccess>>, noteId: string
beforeEach(async () => {
	await db.execute(sql`truncate "workspace", "user" cascade`)
	owner = await newUser()
	a = await loadDriveAccess(owner, (await createWorkspace(owner, { name: 'Edits' })).slug)
	noteId = (await uploadDriveFile(a, null, { name: 'n.md', type: 'text/markdown', data: new TextEncoder().encode(BASE) })).id
})
/** Someone with the note open the whole time. */
async function hold() {
	const held = await useRooms().openDirectConnection(`${a.workspace.id}/${noteId}`, {})
	return { held, text: held.document!.getText('content') }
}
const me = () => ({ by: owner.id, name: owner.username })

describe('reading and editing notes', () => {
	it('an editor\'s edit touches only its span: anchors and cursors elsewhere stay; the revision follows', async () => {
		const { held, text } = await hold()
		const at = BASE.indexOf('Keep this sentence')
		const anchor = createAnchor(text, at, at + 'Keep this sentence'.length)
		const before = await readNote(a, noteId)
		expect(before.markdown).toBe(BASE)

		const token = (await resolveToken((await createToken(a, { name: 'bot', maxRole: 'editor' })).secret))!
		const result = await editNote(token, noteId, { ifRevision: before.revision, operations: [
			{ op: 'replace', find: 'quick brown', replace: 'slow red' },
			{ op: 'insert', at: { afterHeading: 'Notes' }, text: 'Added under Notes.' },
			{ op: 'insert', at: 'end', text: 'The end.\n' },
		] }, { by: 'token:x', name: 'bot' })
		expect(result.mode).toBe('edit')
		const expected = '# Plan\n\nThe slow red fox.\n\n## Notes\nAdded under Notes.\n\nKeep this sentence.\nThe end.\n'
		expect(text.toString()).toBe(expected)
		expect(result.revision).toBe((await readNote(a, noteId)).revision)
		const range = resolveAnchor(text, JSON.parse(JSON.stringify(anchor)))!
		expect(text.toString().slice(range.from, range.to)).toBe('Keep this sentence')
		await held.disconnect()
	})

	it('a find that matches zero or several times, a missing heading and a stale revision change nothing', async () => {
		const { held, text } = await hold()
		const { revision } = await readNote(a, noteId)
		text.insert(0, 'x')
		const fails = async (edits: Parameters<typeof editNote>[2]) => {
			const error = await editNote(a, noteId, edits, me()).then(() => null, (e: { statusCode: number, data?: unknown }) => e)
			expect(text.toString()).toBe(`x${BASE}`)
			return error
		}
		expect((await fails({ operations: [{ op: 'insert', at: 'start', text: 'ok ' }, { op: 'replace', find: 'missing', replace: '' }] }))).toMatchObject({ statusCode: 409, data: { operation: 1, matches: 0 } })
		expect(await fails({ operations: [{ op: 'replace', find: 'e', replace: 'E' }] })).toMatchObject({ statusCode: 409 })
		expect(await fails({ operations: [{ op: 'insert', at: { afterHeading: 'Nope' }, text: 'x' }] })).toMatchObject({ statusCode: 409 })
		expect(await fails({ ifRevision: revision, operations: [{ op: 'insert', at: 'end', text: 'x' }] })).toMatchObject({ statusCode: 409 })
		expect(await fails({ operations: [{ op: 'replace', find: 'quick brown', replace: 'a' }, { op: 'replace', find: 'brown fox', replace: 'b' }] })).toMatchObject({ statusCode: 400 })
		await held.disconnect()
	})

	it('a commenter token always suggests, under the token\'s name; finds skip pending insertions', async () => {
		const member = await newUser()
		await addMember(a, member.email, 'member')
		await setGrant(a, noteId, { subjectType: 'member', userId: member.id, role: 'commenter' })
		const token = (await resolveToken((await createToken(await loadDriveAccess(member, a.workspace.slug), { name: 'Writing assistant', maxRole: 'editor' })).secret))!
		const { held, text } = await hold()
		const author = { by: `token:${token.token!.id}`, name: token.token!.name }
		const first = await editNote(token, noteId, { mode: 'edit', operations: [{ op: 'replace', find: 'quick brown', replace: 'slow red' }] }, author)
		expect(first.mode).toBe('suggest')
		expect(cleanText(text)).toBe(BASE)
		expect(text.toString()).toContain('quick brownslow red')
		// The pending "slow red" is not in the clean text, so this find still matches once.
		await editNote(token, noteId, { operations: [{ op: 'replace', find: 'fox', replace: 'cat' }] }, author)
		expect(listSuggestions(text).map(s => [s.name, s.deleted, s.inserted])).toEqual([['Writing assistant', 'quick brown', 'slow red'], ['Writing assistant', 'fox', 'cat']])
		expect([...marksOf(held.document!).values()].every(e => e.by === author.by)).toBe(true)
		expect((await readNote(token, noteId)).markdown).toBe(BASE)
		review(text, true)
		expect(text.toString()).toBe(BASE.replace('quick brown fox', 'slow red cat'))
		await held.disconnect()
	})

	it('set rejects pending suggestions and changes only what differs; viewers cannot edit', async () => {
		const { held, text } = await hold()
		await editNote(a, noteId, { mode: 'suggest', operations: [{ op: 'insert', at: 'start', text: 'Pending. ' }] }, me())
		const at = BASE.indexOf('Keep')
		const anchor = createAnchor(text, at + 'Pending. '.length, at + 'Pending. '.length + 4)
		await editNote(a, noteId, { operations: [{ op: 'set', text: BASE.replace('# Plan', '# Plan B') }] }, me())
		expect(text.toString()).toBe(BASE.replace('# Plan', '# Plan B'))
		expect(marksOf(held.document!).size).toBe(0)
		const range = resolveAnchor(text, JSON.parse(JSON.stringify(anchor)))!
		expect(text.toString().slice(range.from, range.to)).toBe('Keep')

		const viewer = await newUser()
		await addMember(a, viewer.email, 'member')
		await setGrant(a, noteId, { subjectType: 'member', userId: viewer.id, role: 'viewer' })
		const viewerA = await loadDriveAccess(viewer, a.workspace.slug)
		expect(await status(editNote(viewerA, noteId, { operations: [{ op: 'insert', at: 'end', text: 'x' }] }, me()))).toBe(403)
		expect(await status(readNote(viewerA, noteId))).toBe(200)
		await held.disconnect()
	})
})
