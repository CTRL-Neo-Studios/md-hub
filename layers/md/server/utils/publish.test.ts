/// <reference types="bun" />
import { beforeEach, describe, expect, it } from 'bun:test'
import { eq, sql } from 'drizzle-orm'
import { useTestBlob, useTestDb } from '../../../../test/db'
import type { User } from '#shared/types/db'

const { db, schema } = await useTestDb()
useTestBlob()
// Imported after the mocks above are registered, so they bind to the test database and blob store.
const { loadDriveAccess } = await import('../../../drive/server/utils/access')
const nodes = await import('../../../drive/server/utils/nodes')
const { createWorkspace, setWorkspacePolicies } = await import('../../../drive/server/utils/workspaces')
const { useRooms } = await import('../../../drive/server/utils/rooms')
const publications = await import('../../../drive/server/utils/publications')
const { noteAttachments, publishedText, renderPage } = await import('./publish')
// The md plugin's wiring; test files share one process, so it is registered once for all of them.
await import('../../../../test/md')

const status = (p: Promise<unknown>) => p.then(() => 200, (e: { statusCode?: number }) => e.statusCode ?? 500)
const noLinks = { page: () => undefined, attachment: () => undefined }

describe('rendering a published page', () => {
	it('drops scripts, frames, handlers, script URLs and inline styles', async () => {
		const { html } = await renderPage([
			'<script>alert(1)</script>',
			'<iframe src="https://evil.example"></iframe>',
			'<img src="x" onerror="alert(1)"> <b style="color:red">bold</b>',
			'[bad](javascript:alert(1)) [good](https://example.org)',
			'<form action="/x"><button>go</button></form>',
		].join('\n\n'), noLinks)
		// The script link stays text: Markdown does not make it a link.
		expect(html).not.toMatch(/<script|<iframe|onerror|href="javascript:|style=|<form|<button/i)
		expect(html).toContain('<b>bold</b>')
		expect(html).toContain('href="https://example.org"')
	})

	it('links only to published notes, shows only attached images, and reads title and description', async () => {
		const page = await renderPage('---\ntitle: My page\ndescription: About it\n---\n# Hi\n\n[[Public]] and [[Private]]\n\n![[pic.png]] ![[other.png]]\n\n> [!tip] Note\n> body', {
			page: name => (name === 'Public' ? '/p/ws/public' : undefined),
			attachment: name => (name === 'pic.png' ? '/p/ws/me/_a/1' : undefined),
		})
		expect(page.title).toBe('My page')
		expect(page.description).toBe('About it')
		expect(page.html).toContain('<a href="/p/ws/public" class="wikilink">Public</a>')
		expect(page.html).toContain('<span class="wikilink">Private</span>')
		expect(page.html).toContain('<img src="/p/ws/me/_a/1" alt="pic.png"')
		expect(page.html).not.toContain('other.png"')
		expect(page.html).toContain('class="callout callout-tip"')
		expect(page.html).not.toMatch(/<(wikilink|internal-embed|callout)/)
	})
})

describe('publishing', () => {
	let owner: User, a: Awaited<ReturnType<typeof loadDriveAccess>>
	const me = () => ({ kind: 'user' as const, id: owner.id, name: owner.username })
	const upload = async (name: string, text: string, type = 'text/markdown') =>
		nodes.uploadDriveFile(a, null, { name, type, data: new TextEncoder().encode(text) })
	const reload = async () => { a = await loadDriveAccess(owner, a.workspace.slug) }
	const publish = (id: string) => publications.publishNode(a, me(), id, async data => noteAttachments(a, new TextDecoder().decode(data)))
	const pageText = async (slug: string) => {
		const page = await publications.findPublished(a.workspace.slug, slug)
		return page && publishedText(page.workspace.id, page.node.id, page.publication.versionId)
	}

	beforeEach(async () => {
		await db.execute(sql`truncate "workspace", "user" cascade`)
		owner = (await db.insert(schema.user).values({ id: 'p1', username: 'p1', email: 'p1@x.org', emailVerified: true }).returning())[0]!
		a = await loadDriveAccess(owner, (await createWorkspace(owner, { name: 'Pub' })).slug)
	})

	it('shows the pinned text until republished, and nothing once unpublished or switched off', async () => {
		const note = await upload('My Note.md', 'first')
		expect(await status(publish(note.id))).toBe(403)
		await setWorkspacePolicies(a, { publish: true })
		await reload()
		const published = (await publish(note.id))!
		expect(published.path).toBe(`/p/${a.workspace.slug}/my-note`)
		expect(published.changed).toBe(false)
		expect(await pageText('my-note')).toBe('first')

		// An edit is saved; the page keeps the pinned text until republished.
		const connection = await useRooms().openDirectConnection(`${a.workspace.id}/${note.id}`, {})
		await connection.transact(doc => doc.getText('content').insert(5, ' edit'))
		await connection.disconnect()
		expect((await publications.getPublication(a, note.id))!.changed).toBe(true)
		expect(await pageText('my-note')).toBe('first')
		await publish(note.id)
		expect(await pageText('my-note')).toBe('first edit')

		await setWorkspacePolicies(a, { publish: false })
		expect(await publications.findPublished(a.workspace.slug, 'my-note')).toBeNull()
		await setWorkspacePolicies(a, { publish: true })
		await reload()
		await publications.unpublishNode(a, note.id)
		expect(await publications.findPublished(a.workspace.slug, 'my-note')).toBeNull()
	})

	it('serves only the attachments the pinned text shows, and trashing takes the page down', async () => {
		await setWorkspacePolicies(a, { publish: true })
		await reload()
		const shown = await upload('pic.png', 'png', 'image/png')
		const hidden = await upload('secret.png', 'png', 'image/png')
		const note = await upload('Gallery.md', '![[pic.png]]')
		const other = await upload('Other.md', '![[secret.png]]')
		await publish(note.id)
		const slug = 'gallery'
		expect((await publications.publishedAttachment(a.workspace.slug, slug, shown.id)).status).toBe(200)
		expect(await status(publications.publishedAttachment(a.workspace.slug, slug, hidden.id))).toBe(404)
		// An unpublished note's attachments are not served under any page's address.
		expect(await status(publications.publishedAttachment(a.workspace.slug, 'other', hidden.id))).toBe(404)
		expect(other.id).toBeDefined()
		// A trashed attachment is not served either.
		await nodes.trashDriveNode(a, shown.id)
		expect(await status(publications.publishedAttachment(a.workspace.slug, slug, shown.id))).toBe(404)

		await nodes.trashDriveNode(a, note.id)
		expect(await publications.findPublished(a.workspace.slug, slug)).toBeNull()
		expect(await db.select().from(schema.publication).where(eq(schema.publication.nodeId, note.id))).toEqual([])
	})
})
