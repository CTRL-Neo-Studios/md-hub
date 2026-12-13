<script setup lang="ts">
import type { VersionView } from '#layers/drive/shared/utils/drive'

// A note's versions, newest first, grouped by day. Picking one shows it against the current text (`NoteView`).
const props = defineProps<{ api: string, nodeId: string, canEdit: boolean }>()
const selected = defineModel<VersionView | null>('selected', { default: null })
const emit = defineEmits<{ restored: [] }>()

const base = `${props.api}/nodes/${props.nodeId}/versions`
const toast = useToast()
const { data: versions, refresh } = useFetch<VersionView[]>(base, { server: false, default: () => [] })
defineExpose({ refresh })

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

const label = ref('')
async function save() {
	if (await send('', 'POST', { label: label.value })) label.value = ''
}
const renaming = ref<string | null>(null)
async function rename(version: VersionView) {
	if (renaming.value === null) return
	if (await send(`/${version.id}`, 'PATCH', { label: renaming.value })) {
		renaming.value = null
		selected.value = versions.value.find(v => v.id === version.id) ?? null
	}
}
async function restore(version: VersionView) {
	if (await send(`/${version.id}/restore`, 'POST')) {
		toast.add({ color: 'success', title: 'Version restored', description: 'The text from before is kept as a version.' })
		selected.value = null
		emit('restored')
	}
}
async function remove(version: VersionView) {
	if (await send(`/${version.id}`, 'DELETE')) selected.value = null
}

const kindLabels: Record<VersionView['kind'], string> = { auto: 'Automatic', named: 'Named', restore: 'Before a restore', publish: 'Published' }
const days = computed(() => {
	const groups: { day: string, versions: VersionView[] }[] = []
	for (const v of versions.value) {
		const day = new Date(v.createdAt).toLocaleDateString(undefined, { dateStyle: 'full' })
		if (groups.at(-1)?.day !== day) groups.push({ day, versions: [] })
		groups.at(-1)!.versions.push(v)
	}
	return groups
})
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: 'short' })
</script>

<template>
	<div class="flex flex-col gap-3">
		<form v-if="canEdit" class="flex gap-2" @submit.prevent="save">
			<UInput v-model="label" placeholder="Name this version" size="sm" class="flex-1" aria-label="Version name" />
			<UButton type="submit" label="Save" size="sm" :disabled="!label.trim()" />
		</form>
		<p v-if="!versions.length" class="text-sm text-muted">
			No versions yet. One is saved while the note is edited, at most every ten minutes.
		</p>
		<div v-for="group in days" :key="group.day" class="flex flex-col gap-1">
			<h3 class="text-xs font-medium text-muted">
				{{ group.day }}
			</h3>
			<div
				v-for="v in group.versions"
				:key="v.id"
				class="flex flex-col gap-1 rounded-md border p-2 text-sm"
				:class="selected?.id === v.id ? 'border-primary bg-elevated' : 'border-default'"
			>
				<button type="button" class="flex flex-col items-start gap-0.5 text-left" @click="selected = selected?.id === v.id ? null : v">
					<span class="flex w-full items-center gap-2">
						<span class="font-medium">{{ v.label ?? time(v.createdAt) }}</span>
						<span v-if="v.label" class="text-xs text-muted">{{ time(v.createdAt) }}</span>
						<UBadge :label="kindLabels[v.kind]" color="neutral" variant="subtle" size="sm" class="ms-auto" />
					</span>
					<span class="text-xs text-muted">{{ v.author?.name ?? 'Unknown' }}</span>
				</button>
				<template v-if="selected?.id === v.id && canEdit">
					<form v-if="renaming !== null" class="flex gap-2" @submit.prevent="rename(v)">
						<UInput v-model="renaming" size="xs" class="flex-1" autofocus aria-label="Version name" />
						<UButton type="submit" label="Save" size="xs" :disabled="!renaming.trim()" />
						<UButton label="Cancel" size="xs" color="neutral" variant="ghost" @click="renaming = null" />
					</form>
					<div v-else class="flex flex-wrap gap-1">
						<UButton label="Restore" icon="i-lucide-history" size="xs" @click="restore(v)" />
						<UButton :label="v.label ? 'Rename' : 'Name'" icon="i-lucide-pencil" size="xs" color="neutral" variant="ghost" @click="renaming = v.label ?? ''" />
						<UButton
							v-if="v.kind === 'auto' || v.kind === 'named'"
							label="Delete"
							icon="i-lucide-trash-2"
							size="xs"
							color="error"
							variant="ghost"
							@click="remove(v)"
						/>
					</div>
				</template>
			</div>
		</div>
	</div>
</template>
