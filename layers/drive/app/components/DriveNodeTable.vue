<script setup lang="ts">
import type { ContextMenuItem, DropdownMenuItem, TableColumn, TableRow } from '@nuxt/ui'
import type { DriveItem } from '#layers/drive/shared/utils/drive'

const props = defineProps<{
	nodes: DriveItem[]
	loading?: boolean
	trash?: boolean
	/** The right-click menu outside the rows (e.g. New, Upload). */
	background: ContextMenuItem[][]
}>()
const emit = defineEmits<{
	rename: [DriveItem], move: [DriveItem], share: [DriveItem], trash: [DriveItem], restore: [DriveItem], delete: [DriveItem]
}>()
const { slug, base, openPath } = useDrive()

const columns: TableColumn<DriveItem>[] = [
	{ accessorKey: 'name', header: 'Name' },
	{ accessorKey: 'myRole', header: 'Access' },
	{ accessorKey: 'size', header: 'Size' },
	{ accessorKey: 'updatedAt', header: 'Modified' },
	{ id: 'actions' },
]

const formatSize = (bytes: number) => {
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const i = bytes ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0
	return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`
}
const formatDate = (value: string) => new Date(value).toLocaleString()
const linkTo = (node: DriveItem) => (node.kind === 'folder' ? `/w/${slug.value}/f/${node.id}` : openPath(node))

function actions(node: DriveItem): DropdownMenuItem[][] {
	if (props.trash) {
		return [[
			{ label: 'Restore', icon: 'i-lucide-undo-2', onSelect: () => emit('restore', node) },
		], hasNodeRole(node.myRole, 'owner') ? [
			{ label: 'Delete forever', icon: 'i-lucide-trash-2', color: 'error', onSelect: () => emit('delete', node) },
		] : []]
	}
	const edit = hasNodeRole(node.myRole, 'editor')
	const open = linkTo(node)
	return [
		[
			...(open ? [{ label: 'Open', icon: node.kind === 'folder' ? 'i-lucide-folder-open' : 'i-lucide-file-text', to: open }] : []),
			...(node.kind === 'file' ? [{ label: 'Download', icon: 'i-lucide-download', to: `${base.value}/nodes/${node.id}/content`, external: true }] : []),
		],
		[
			...(hasNodeRole(node.myRole, 'owner') ? [{ label: 'Share', icon: 'i-lucide-user-plus', onSelect: () => emit('share', node) }] : []),
			...(edit ? [
				{ label: 'Rename', icon: 'i-lucide-pencil', onSelect: () => emit('rename', node) },
				{ label: 'Move', icon: 'i-lucide-folder-input', onSelect: () => emit('move', node) },
			] : []),
		],
		edit ? [{ label: 'Move to trash', icon: 'i-lucide-trash', color: 'error' as const, onSelect: () => emit('trash', node) }] : [],
	]
}

// One menu for the whole table: the background's, replaced by a row's when the click lands on a row
// (the capture listener runs first, the row's `contextmenu` after it).
const menu = shallowRef<ContextMenuItem[][]>([])
const onRowMenu = (_event: Event, row: TableRow<DriveItem>) => (menu.value = actions(row.original))
</script>

<template>
	<UContextMenu :items="menu">
		<div class="min-h-full flex-1" @contextmenu.capture="menu = background">
			<UTable
				:data="nodes"
				:columns="columns"
				:loading="loading"
				:empty="trash ? 'The trash is empty.' : 'Nothing here yet.'"
				:ui="{
					base: 'table-fixed border-separate border-spacing-0',
					thead: '[&>tr]:bg-elevated/50 [&>tr]:after:content-none',
					tbody: '[&>tr]:last:[&>td]:border-b-0',
					th: 'py-2 first:rounded-l-lg last:rounded-r-lg border-y border-default first:border-l last:border-r',
					td: 'border-b border-default',
					separator: 'h-0',
				}"
				@contextmenu="onRowMenu"
			>
		<template #name-cell="{ row }">
			<div class="flex items-center gap-2">
				<UIcon :name="row.original.kind === 'folder' ? 'i-lucide-folder' : 'i-lucide-file'" class="size-4 shrink-0 text-muted" />
				<NuxtLink
					v-if="!trash && linkTo(row.original)"
					:to="linkTo(row.original)!"
					class="font-medium text-highlighted hover:underline"
				>{{ row.original.name }}</NuxtLink>
				<a
					v-else-if="!trash"
					:href="`${base}/nodes/${row.original.id}/content`"
					class="text-highlighted hover:underline"
				>{{ row.original.name }}</a>
				<span v-else>{{ row.original.name }}</span>
			</div>
		</template>
		<template #myRole-cell="{ row }">
			<UBadge :label="nodeRoleLabels[row.original.myRole]" color="neutral" variant="subtle" />
		</template>
		<template #size-cell="{ row }">
			<span class="text-muted">{{ row.original.kind === 'file' ? formatSize(row.original.size) : '—' }}</span>
		</template>
		<template #updatedAt-cell="{ row }">
			<span class="text-muted">{{ formatDate(row.original.updatedAt) }}</span>
		</template>
		<template #actions-cell="{ row }">
			<div class="flex justify-end">
				<UDropdownMenu :items="actions(row.original)" :content="{ align: 'end' }">
					<UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="ghost" :aria-label="`Actions for ${row.original.name}`" />
				</UDropdownMenu>
			</div>
		</template>
			</UTable>
		</div>
	</UContextMenu>
</template>
