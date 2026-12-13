import type * as Y from 'yjs'
import type { schema } from '@nuxthub/db'
import { nodeBlobKey } from '../../../drive/server/utils/access'
import { useBlob } from '../../../drive/server/utils/blob'
import { writeDriveFile } from '../../../drive/server/utils/nodes'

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

/** Writes the note's text back to its file: the one place note text leaves the room (plans/README.md, invariant 7). */
export async function exportNote(node: DriveNode, document: Y.Doc) {
	await writeDriveFile(node, new TextEncoder().encode(noteText(document).toString()))
}
