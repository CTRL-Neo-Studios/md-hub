import type * as Y from 'yjs'
import { useServerHooks } from 'nuxt/server'
import type { schema } from '@nuxthub/db'
import type { Author } from '../../../drive/shared/utils/drive'
import { nodeBlobKey } from '../../../drive/server/utils/access'
import { useBlob } from '../../../drive/server/utils/blob'
import { writeDriveFile } from '../../../drive/server/utils/nodes'
import { addVersion, contentHash, newestVersion } from '../../../drive/server/utils/versions'
import { replaceText } from '../../shared/text'
import { checkSuggesterUpdate, cleanText, review } from '../../shared/suggestions'

type DriveNode = typeof schema.node.$inferSelect

export const isNote = (node: DriveNode) => node.mimeType === 'text/markdown'

/** The note's Markdown inside its room. */
export const noteText = (document: Y.Doc) => document.getText('content')

/**
 * Fills an empty room from the note's file (an upload or an import). Line breaks become `\n`: CodeMirror counts
 * `\r\n` as one character and Yjs as two, which would shift every edit made after it. A byte order mark is dropped:
 * before `---` it hides the frontmatter. The file keeps both until the note is first edited.
 */
export async function seedNote(node: DriveNode, document: Y.Doc) {
	const file = await useBlob().get(nodeBlobKey(node.workspaceId, node.id))
	if (!file) return
	const text = new TextDecoder().decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n')
	if (text) noteText(document).insert(0, text)
}

/**
 * The note's clean text as bytes (no pending insertions, text only marked for deletion kept):
 * what leaves the room as its file, its versions and its published page (plans/README.md, invariant 7).
 */
export const noteContent = (document: Y.Doc) => new TextEncoder().encode(cleanText(noteText(document)))

/** Writes the note's text back to its file. */
export async function exportNote(node: DriveNode, document: Y.Doc) {
	await writeDriveFile(node, noteContent(document))
}

/** How long automatic versions are apart, at least. */
export const autoVersionGap = 10 * 60 * 1000

/** After a save: a new automatic version if the text differs from the newest version and the last automatic one is old enough. */
export async function autoVersion(node: DriveNode, document: Y.Doc, author: Author | null) {
	const data = noteContent(document)
	if ((await newestVersion(node.id))?.contentHash === contentHash(data)) return
	const lastAuto = await newestVersion(node.id, 'auto')
	if (lastAuto && Date.now() - lastAuto.createdAt.getTime() < autoVersionGap) return
	await addVersion(node, { kind: 'auto', data, author })
}

/**
 * Makes the note's text `data` as one ordinary edit that people in the note see live (`replaceText`).
 * Pending suggestions are rejected in the same change, so the diff runs against the clean text.
 */
export function restoreNote(document: Y.Doc, data: Uint8Array) {
	const text = noteText(document)
	document.transact(() => {
		review(text, false)
		replaceText(text, new TextDecoder().decode(data).replace(/\r\n?/g, '\n'))
	})
}

/** Markdown files open as notes: their room holds the text, and the file and the versions follow the room. */
export function wireNotes() {
	const hooks = useServerHooks()
	hooks.hook('drive:room:seed', ({ node, document }) => (isNote(node) ? seedNote(node, document) : undefined))
	hooks.hook('drive:room:stored', async ({ node, document, author }) => {
		if (!isNote(node)) return
		await exportNote(node, document)
		await autoVersion(node, document, author)
	})
	hooks.hook('drive:room:content', ({ node, document, content }) => {
		if (isNote(node)) content.data = noteContent(document)
	})
	hooks.hook('drive:room:restore', ({ node, document, data }) => (isNote(node) ? restoreNote(document, data) : undefined))
	hooks.hook('drive:room:check', ({ node, document, update, author, clientIds, result }) => {
		if (isNote(node)) result.error = checkSuggesterUpdate(document, update, author, clientIds)
	})
}
