import { useServerHooks } from 'nuxt/server'
import { autoVersion, exportNote, isNote, noteContent, restoreNote, seedNote } from '../utils/notes'

// Markdown files open as notes: their room holds the text, and the file and the versions follow the room.
export default defineNitroPlugin(() => {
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
})
