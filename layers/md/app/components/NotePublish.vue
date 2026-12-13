<script setup lang="ts">
import type { PublicationView } from '#layers/drive/shared/utils/drive'

// Publishing a note as a public page: its address, when it was published, whether the note changed since.
const props = defineProps<{ nodeId: string, canPublish: boolean }>()
const { base, call, workspace } = useDrive()
const path = `/nodes/${props.nodeId}/publication`
const open = ref(false)
const { data: publication, refresh } = useFetch<PublicationView | null>(() => `${base.value}${path}`, { server: false, immediate: false })
watch(open, value => value && refresh())
const policyOn = computed(() => !!workspace.data.value?.policies.publish)
const url = computed(() => publication.value && `${location.origin}${publication.value.path}`)
const { copy, copied } = useClipboard()

async function publish() {
	const result = await call<PublicationView>(path, { method: 'POST' })
	if (result) publication.value = result
}
async function unpublish() {
	if (await call(path, { method: 'DELETE' }) !== false) publication.value = null
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
	<UPopover v-model:open="open">
		<UButton label="Publish" icon="i-lucide-globe" size="sm" color="neutral" variant="outline" />
		<template #content>
			<div class="flex w-80 flex-col gap-3 p-4 text-sm">
				<template v-if="publication">
					<p class="font-medium">
						Published
					</p>
					<div class="flex gap-2">
						<UInput :model-value="url!" readonly size="sm" class="flex-1" aria-label="Public address" />
						<UButton :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" size="sm" color="neutral" variant="outline" aria-label="Copy address" @click="copy(url!)" />
						<UButton icon="i-lucide-external-link" size="sm" color="neutral" variant="outline" :to="publication.path" target="_blank" aria-label="Open page" />
					</div>
					<p class="text-muted">
						{{ when(publication.publishedAt) }}{{ publication.publishedBy ? ` by ${publication.publishedBy}` : '' }}.
						{{ publication.changed ? 'The note has changed since: republish to show the changes.' : 'The page shows the note as it is.' }}
					</p>
					<div v-if="canPublish" class="flex gap-2">
						<UButton label="Republish" size="sm" :disabled="!policyOn" @click="publish" />
						<UButton label="Unpublish" size="sm" color="error" variant="ghost" @click="unpublish" />
					</div>
				</template>
				<template v-else>
					<p class="text-muted">
						A public web page anyone can read, without signing in. It stays as published until you republish.
					</p>
					<UButton v-if="canPublish && policyOn" label="Publish" size="sm" class="self-start" @click="publish" />
				</template>
				<p v-if="!policyOn" class="text-xs text-muted">
					Publishing is off in this workspace. Owners and admins can turn it on in Settings.
				</p>
				<p v-else-if="!canPublish" class="text-xs text-muted">
					Only owners of the note can publish it.
				</p>
			</div>
		</template>
	</UPopover>
</template>
