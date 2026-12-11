<script setup lang="ts">
import type { DriveItem } from '#layers/drive/shared/utils/drive'

const props = defineProps<{ base: string, node: DriveItem }>()
// `false` when cancelled; otherwise the destination folder id, null for the workspace root.
const emit = defineEmits<{ close: [parentId: string | null | false] }>()

const trail = ref<{ id: string, name: string }[]>([])
const here = computed(() => trail.value.at(-1)?.id ?? null)
const { data: folders } = useFetch<DriveItem[]>(() => `${props.base}/nodes`, {
	query: computed(() => (here.value ? { parent: here.value } : {})),
	transform: items => items.filter(i => i.kind === 'folder' && i.id !== props.node.id && hasNodeRole(i.myRole, 'editor')),
})
</script>

<template>
	<UModal :title="`Move ${node.name}`" :close="{ onClick: () => emit('close', false) }">
		<template #body>
			<UBreadcrumb
				class="mb-3"
				:items="[{ label: 'Workspace', icon: 'i-lucide-house', onClick: () => (trail = []) },
					...trail.map((f, i) => ({ label: f.name, onClick: () => (trail = trail.slice(0, i + 1)) }))]"
			/>
			<div class="flex flex-col">
				<UButton
					v-for="folder in folders"
					:key="folder.id"
					:label="folder.name"
					icon="i-lucide-folder"
					color="neutral"
					variant="ghost"
					class="justify-start"
					@click="trail.push({ id: folder.id, name: folder.name })"
				/>
				<p v-if="!folders?.length" class="text-sm text-muted">No folders you can move into here.</p>
			</div>
		</template>
		<template #footer>
			<div class="flex w-full justify-end gap-2">
				<UButton label="Cancel" color="neutral" variant="outline" @click="emit('close', false)" />
				<UButton label="Move here" :disabled="here === node.parentId" @click="emit('close', here)" />
			</div>
		</template>
	</UModal>
</template>
