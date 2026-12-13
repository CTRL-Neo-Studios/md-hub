import type { ThreadView } from '#layers/drive/shared/utils/drive'
import type { TextAnchor } from '#layers/md/shared/anchors'

/** A note's comment threads and the calls that change them. `api` as for `NoteEditor`. A failed call shows a toast. */
export function useNoteComments(api: string, nodeId: string) {
	const base = `${api}/nodes/${nodeId}`
	const toast = useToast()
	// In the browser only: dates are shown in the visitor's own time zone.
	const { data: threads, refresh } = useFetch<ThreadView[]>(`${base}/threads`, { server: false, default: () => [] })

	async function send(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: Record<string, unknown>) {
		try {
			await $fetch(`${base}${path}`, { method, body })
			await refresh()
			return true
		} catch (error) {
			toast.add({ color: 'error', icon: 'i-lucide-circle-alert', title: (error as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Something went wrong' })
			return false
		}
	}

	return {
		threads,
		refresh,
		start: (anchor: TextAnchor, quote: string, body: string) => send('/threads', 'POST', { anchor, quote, body }),
		reply: (threadId: string, body: string) => send(`/threads/${threadId}/comments`, 'POST', { body }),
		resolve: (threadId: string, resolved: boolean) => send(`/threads/${threadId}`, 'PATCH', { resolved }),
		edit: (commentId: string, body: string) => send(`/comments/${commentId}`, 'PATCH', { body }),
		remove: (commentId: string) => send(`/comments/${commentId}`, 'DELETE'),
	}
}

export type NoteComments = ReturnType<typeof useNoteComments>
