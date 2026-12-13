import type { WorkspaceView } from '#layers/drive/shared/utils/drive'

type CallOptions = { method?: 'POST' | 'PATCH' | 'DELETE', body?: FormData | Record<string, unknown>, query?: Record<string, string> }

/** The workspace in the route, and API calls into it. A failed call shows a toast and returns `false`. */
export function useDrive() {
	const route = useRoute()
	const toast = useToast()
	const slug = computed(() => String(route.params.workspace))
	const base = computed(() => `/api/v1/workspaces/${slug.value}`)
	const workspace = useFetch<WorkspaceView>(base, { key: computed(() => `workspace:${slug.value}`) })

	async function call<T>(path: string, options: CallOptions = {}): Promise<T | false> {
		try {
			return await $fetch<T>(`${base.value}${path}`, options)
		} catch (error) {
			const e = error as { data?: { statusMessage?: string, message?: string } }
			toast.add({ color: 'error', icon: 'i-lucide-circle-alert', title: e.data?.statusMessage ?? e.data?.message ?? 'Something went wrong' })
			return false
		}
	}

	const myRole = computed(() => workspace.data.value?.myRole)
	const open: Record<string, string> = useAppConfig().drive.open
	/** The page an app registered for this file's type (app.config `drive.open`), if any. */
	const openPath = (node: { id: string, kind: string, mimeType: string | null }) => {
		const page = node.kind === 'file' && node.mimeType ? open[node.mimeType] : undefined
		return page?.replace('{workspace}', slug.value).replace('{node}', node.id)
	}
	return { slug, base, workspace, myRole, call, openPath }
}
