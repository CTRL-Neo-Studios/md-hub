<script setup lang="ts">
import type { DriveItem, SharedView } from '#layers/drive/shared/utils/drive'

// A share link: a folder is browsed here; a file opens in the page its app registered (app.config `drive.openLink`).
definePageMeta({ layout: 'shared' })

const route = useRoute()
const token = String(route.params.token)
const api = `/api/v1/links/${token}`
const { data: shared, error } = await useFetch<SharedView>(api)
if (error.value && error.value.statusCode !== 404) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage, fatal: true })
if (!shared.value) throw createError({ statusCode: 404, statusMessage: 'This link does not work', fatal: true })

const openLink: Record<string, string> = useAppConfig().drive.openLink
const pageOf = (node: Pick<DriveItem, 'id' | 'kind' | 'mimeType'>) =>
	node.kind === 'file' && node.mimeType ? openLink[node.mimeType]?.replace('{token}', token).replace('{node}', node.id) : undefined
const root = shared.value.node
if (pageOf(root)) await navigateTo(pageOf(root), { replace: true })

const folderId = computed(() => (route.params.folderId as string | undefined) ?? root.id)
type Folder = { node: DriveItem, path: { id: string, name: string }[] }
const { data: folder } = await useFetch<Folder>(() => `${api}/nodes/${folderId.value}`, { immediate: root.kind === 'folder' })
const { data: children, status } = await useFetch<DriveItem[]>(() => `${api}/nodes`, {
	query: computed(() => ({ parent: folderId.value })),
	immediate: root.kind === 'folder',
})
useHead({ title: computed(() => folder.value?.node.name ?? root.name) })

// The path inside the link: what lies above the shared folder stays hidden.
const breadcrumb = computed(() => [
	...(folder.value?.path ?? []).map(p => ({ label: p.name, to: p.id === root.id ? `/s/${token}` : `/s/${token}/${p.id}` })),
	{ label: folder.value?.node.name ?? root.name, icon: root.kind === 'folder' ? 'i-lucide-folder' : 'i-lucide-file' },
])
const hrefOf = (node: DriveItem) => pageOf(node) ?? (node.kind === 'folder' ? `/s/${token}/${node.id}` : undefined)
</script>

<template>
	<div class="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
		<UBreadcrumb :items="breadcrumb" />
		<p class="text-sm text-muted">
			From {{ shared!.workspaceName }}. You can {{ { viewer: 'view', commenter: 'comment on', editor: 'edit', owner: 'edit' }[root.myRole] }} this.
		</p>
		<UPageCard v-if="root.kind === 'file'" :title="root.name" variant="subtle">
			<UButton label="Download" icon="i-lucide-download" :to="`${api}/nodes/${root.id}/content`" external class="self-start" />
		</UPageCard>
		<UTable v-else :data="children ?? []" :columns="[{ accessorKey: 'name', header: 'Name' }]" :loading="status === 'pending'" empty="This folder is empty.">
			<template #name-cell="{ row }">
				<div class="flex items-center gap-2">
					<UIcon :name="row.original.kind === 'folder' ? 'i-lucide-folder' : 'i-lucide-file'" class="size-4 shrink-0 text-muted" />
					<NuxtLink v-if="hrefOf(row.original)" :to="hrefOf(row.original)" class="font-medium text-highlighted hover:underline">
						{{ row.original.name }}
					</NuxtLink>
					<a v-else :href="`${api}/nodes/${row.original.id}/content`" class="text-highlighted hover:underline">{{ row.original.name }}</a>
				</div>
			</template>
		</UTable>
	</div>
</template>
