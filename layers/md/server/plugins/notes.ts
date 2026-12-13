import { useServerHooks } from 'nuxt/server'
import { exportNote, isNote, seedNote } from '../utils/notes'

// Markdown files open as notes: their room holds the text, and the file follows the room.
export default defineNitroPlugin(() => {
	const hooks = useServerHooks()
	hooks.hook('drive:room:seed', ({ node, document }) => (isNote(node) ? seedNote(node, document) : undefined))
	hooks.hook('drive:room:stored', ({ node, document }) => (isNote(node) ? exportNote(node, document) : undefined))
})
