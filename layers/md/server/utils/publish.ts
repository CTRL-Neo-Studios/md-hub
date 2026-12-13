import { createError } from 'nuxt/server'
import { parseMarkdown, type MarkdownDocument, type Node as ComarkNode } from 'comark'
import security from 'comark/plugins/security'
import { renderHtmlFromDocument } from '@comark/html'
import ofm from '@type32/codemirror-rich-obsidian-editor/comark'
import { versionBlobKey, type Caller } from '../../../drive/server/utils/access'
import { useBlob } from '../../../drive/server/utils/blob'
import { listDriveFiles } from '../../../drive/server/utils/nodes'
import type { Attachment } from '../../../drive/server/utils/publications'

type Node = MarkdownDocument['nodes'][number]

// What a published page may contain. Anything else (script, iframe, form, style, unknown components) is dropped,
// keeping the text of harmless unknown tags. The page is on the app's own origin, so this is the XSS boundary.
const allowedTags = [
	'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 'del', 's', 'mark', 'code', 'pre', 'blockquote',
	'ul', 'ol', 'li', 'input', 'a', 'img', 'hr', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div', 'sup', 'sub',
	'kbd', 'details', 'summary', 'section',
	// From the editor's Obsidian syntax; rewritten to the tags above before rendering.
	'wikilink', 'internal-embed', 'hashtag', 'callout', 'callout-title', 'callout-content',
]
const droppedTags = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'textarea', 'select', 'button', 'form', 'svg', 'math'])
const sanitize = security({
	allowedTags,
	tagFallback: element => (droppedTags.has(element[0]) ? false : ['span', {}, ...element.slice(2) as ComarkNode[]]),
})

// Versions never change, so their text is cached by id: a republish points at a new id and shows at once.
// shortcut: a plain map dropping its oldest entry past 200 notes; use an LRU if many pages are read.
const texts = new Map<string, string>()

/** The text of a note's version, from storage or the cache. */
export async function publishedText(workspaceId: string, nodeId: string, versionId: string) {
	const cached = texts.get(versionId)
	if (cached !== undefined) return cached
	const file = await useBlob().get(versionBlobKey(workspaceId, nodeId, versionId))
	if (!file) throw createError({ statusCode: 404, statusMessage: 'Page not found' })
	const text = await file.text()
	texts.set(versionId, text)
	if (texts.size > 200) texts.delete(texts.keys().next().value!)
	return text
}

/** What the text links to: another published page by note name, an attachment by file name. Both answer undefined for "plain text". */
export type PageLinks = { page: (name: string) => string | undefined, attachment: (name: string) => string | undefined }

function parse(text: string, links?: PageLinks) {
	return parseMarkdown(text, {
		plugins: [
			ofm({
				resolveLink: (target): Record<string, string> | undefined => {
					const src = links?.attachment(target)
					if (src) return { src }
					const href = links?.page(target)
					return href ? { href } : undefined
				},
			}),
			sanitize,
		],
	})
}

/** The editor's Obsidian tags as plain HTML, and no inline styles. */
function rewrite(node: Node): Node {
	if (typeof node === 'string' || !Array.isArray(node)) return node
	const [tag, { style: _style, ...attrs }, ...rest] = node as [string, Record<string, unknown>, ...Node[]]
	const children = rest.map(rewrite)
	switch (tag) {
		case 'wikilink':
			return attrs.href ? ['a', { href: attrs.href, class: 'wikilink' }, ...children] : ['span', { class: 'wikilink' }, ...children]
		case 'internal-embed':
			return attrs.src ? ['img', { src: attrs.src, alt: attrs.target }] : ['span', { class: 'wikilink' }, String(attrs.target ?? '')]
		case 'hashtag':
			return ['span', { class: 'tag' }, ...children]
		case 'callout':
			return ['div', { class: `callout callout-${String(attrs.type ?? 'note')}` }, ...children]
		case 'callout-title':
			return ['p', { class: 'callout-title' }, ...children]
		case 'callout-content':
			return ['div', { class: 'callout-content' }, ...children]
		default:
			return [tag, attrs, ...children] as Node
	}
}

/** A published page: safe HTML, and title and description from the frontmatter when it has them. */
export async function renderPage(text: string, links: PageLinks) {
	const document = await parse(text, links)
	const html = await renderHtmlFromDocument({ ...document, nodes: document.nodes.map(rewrite) })
	const fm = document.frontmatter as { title?: unknown, description?: unknown }
	return {
		html,
		title: typeof fm.title === 'string' ? fm.title : undefined,
		description: typeof fm.description === 'string' ? fm.description : undefined,
	}
}

function embeds(nodes: Node[], found: Set<string>) {
	for (const node of nodes) {
		if (typeof node === 'string' || !Array.isArray(node)) continue
		const [tag, attrs, ...children] = node as [string, Record<string, unknown>, ...Node[]]
		if (tag === 'internal-embed' && typeof attrs.target === 'string') found.add(attrs.target)
		embeds(children, found)
	}
	return found
}

/**
 * The images the text embeds (`![[name]]`) that the publisher can see in the workspace: the only files the page serves.
 * shortcut: matched by file name like the editor; with two images of one name, the first wins.
 */
export async function noteAttachments(publisher: Caller, text: string): Promise<Attachment[]> {
	const names = embeds((await parse(text)).nodes, new Set())
	if (!names.size) return []
	const images = await listDriveFiles(publisher, 'image/')
	return [...names].flatMap((name) => {
		const image = images.find(i => i.name === name)
		return image ? [{ id: image.id, name: image.name }] : []
	})
}
