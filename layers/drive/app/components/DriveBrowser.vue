<script setup lang="ts">
import type { DriveItem } from '#layers/drive/shared/utils/drive'
import { DriveNameModal } from '#components'

const props = defineProps<{ folderId: string | null }>()
const { slug, base, myRole, call, openPath } = useDrive()

const { data: nodes, status, refresh } = useFetch<DriveItem[]>(() => `${base.value}/nodes`, {
	query: computed(() => (props.folderId ? { parent: props.folderId } : {})),
})
type Folder = { node: DriveItem, path: { id: string, name: string }[] }
const { data: folder } = useFetch<Folder>(() => `${base.value}/nodes/${props.folderId}`, { immediate: !!props.folderId })

const canAdd = computed(() => (props.folderId ? hasNodeRole(folder.value?.node.myRole, 'editor') : myRole.value !== undefined && myRole.value !== 'guest'))
const breadcrumb = computed(() => [
	{ label: 'Files', icon: 'i-lucide-house', to: `/w/${slug.value}` },
	...(folder.value?.path ?? []).map(p => ({ label: p.name, to: `/w/${slug.value}/f/${p.id}` })),
	...(folder.value ? [{ label: folder.value.node.name }] : []),
])

const actions = useDriveActions(refresh)
const nameModal = useOverlay().create(DriveNameModal)
async function newFolder() {
	const name = await nameModal.open({ title: 'New folder', action: 'Create', placeholder: 'Folder name' }).result
	if (name && await call('/nodes', { method: 'POST', body: { parentId: props.folderId, name } })) await refresh()
}

// Empty files of the types apps registered (app.config `drive.create`), opened right away.
const { drive } = useAppConfig()
async function create(kind: { label: string, mimeType: string, extension: string }) {
	const name = await nameModal.open({ title: kind.label, action: 'Create', placeholder: 'Name' }).result
	if (!name) return
	const form = new FormData()
	form.append('files', new File([], name.endsWith(kind.extension) ? name : `${name}${kind.extension}`, { type: kind.mimeType }))
	const created = await call<DriveItem[]>('/files', { method: 'POST', body: form, query: props.folderId ? { parent: props.folderId } : {} })
	const page = created && openPath(created[0]!)
	if (page) await navigateTo(page)
	else await refresh()
}
const newItems = computed(() => [[
	{ label: 'New folder', icon: 'i-lucide-folder-plus', onSelect: newFolder },
	...drive.create.map(kind => ({ label: kind.label, icon: kind.icon, onSelect: () => create(kind) })),
]])

const refreshItem = { label: 'Refresh', icon: 'i-lucide-refresh-cw', onSelect: () => refresh() }
// Right-click outside the rows: what the New and Upload buttons do.
const background = computed(() => canAdd.value
	? [newItems.value[0]!, [{ label: 'Upload files', icon: 'i-lucide-upload', onSelect: () => picker.value?.click() }], [refreshItem]]
	: [[refreshItem]])

const picker = ref<HTMLInputElement>()
const uploading = ref(false)
async function upload(event: Event) {
	const input = event.target as HTMLInputElement
	if (!input.files?.length) return
	const form = new FormData()
	for (const file of input.files) form.append('files', file)
	uploading.value = true
	await call('/files', { method: 'POST', body: form, query: props.folderId ? { parent: props.folderId } : {} })
	uploading.value = false
	input.value = ''
	await refresh()
}
</script>

<template>
	<UDashboardPanel>
		<template #header>
			<UDashboardNavbar>
				<template #leading>
					<UDashboardSidebarCollapse />
				</template>
				<template #left>
					<UBreadcrumb :items="breadcrumb" />
				</template>
				<template #right>
					<template v-if="canAdd">
						<UDropdownMenu :items="newItems">
							<UButton label="New" icon="i-lucide-plus" color="neutral" variant="outline" trailing-icon="i-lucide-chevron-down" />
						</UDropdownMenu>
						<UButton label="Upload" icon="i-lucide-upload" :loading="uploading" @click="picker?.click()" />
						<input ref="picker" type="file" multiple hidden @change="upload">
					</template>
				</template>
			</UDashboardNavbar>
		</template>
		<template #body>
			<DriveNodeTable
				:nodes="nodes ?? []"
				:loading="status === 'pending'"
				:background="background"
				@rename="actions.rename"
				@move="actions.move"
				@share="actions.share"
				@trash="actions.trash"
			/>
		</template>
	</UDashboardPanel>
</template>
