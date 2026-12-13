import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { findPublished, listPublished } from '#layers/drive/server/utils/publications'
import { publishedText, renderPage } from '#layers/md/server/utils/publish'

// A published page, for anyone: its HTML (sanitized), title and description.
export default defineHandler(async (event) => {
	const workspaceSlug = getRouterParam(event, 'workspace') ?? ''
	const slug = getRouterParam(event, 'slug') ?? ''
	const page = await findPublished(workspaceSlug, slug)
	if (!page || page.node.mimeType !== 'text/markdown') throw createError({ statusCode: 404, statusMessage: 'Page not found' })
	const base = `/p/${workspaceSlug}`
	// Links to notes published in the same workspace; anything else stays text.
	const published = new Map((await listPublished(page.workspace.id)).map(p => [p.name.replace(/\.md$/i, ''), p.slug]))
	const attachments = new Map(page.publication.attachments.map(f => [f.name, f.id]))
	const text = await publishedText(page.workspace.id, page.node.id, page.publication.versionId)
	const rendered = await renderPage(text, {
		page: name => (published.has(name) ? `${base}/${published.get(name)}` : undefined),
		attachment: name => (attachments.has(name) ? `${base}/${slug}/_a/${attachments.get(name)}` : undefined),
	})
	return {
		...rendered,
		title: rendered.title ?? page.node.name.replace(/\.md$/i, ''),
		workspaceName: page.workspace.name,
		publishedAt: page.publication.publishedAt.toISOString(),
	}
})
