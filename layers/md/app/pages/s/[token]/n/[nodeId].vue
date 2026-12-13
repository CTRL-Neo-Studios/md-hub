<script setup lang="ts">
import type { DriveItem } from '#layers/drive/shared/utils/drive'
import type { NotePerson } from '#layers/md/app/utils/presence'

// A note opened through a share link, by anyone holding it (app.config `drive.openLink`).
definePageMeta({ layout: 'shared' })

const route = useRoute()
const token = String(route.params.token)
const api = `/api/v1/links/${token}`
type Note = { node: DriveItem & { workspaceId: string }, path: { id: string, name: string }[] }
const { data, error } = await useFetch<Note>(() => `${api}/nodes/${route.params.nodeId}`)
if (error.value && error.value.statusCode !== 404) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage, fatal: true })
if (!data.value || data.value.node.mimeType !== 'text/markdown') throw createError({ statusCode: 404, statusMessage: 'This link does not work', fatal: true })

const title = computed(() => data.value?.node.name.replace(/\.md$/i, '') ?? '')
useHead({ title })
// Folders inside the link lead back to its folder view; the link's own folder is `/s/<token>`.
const breadcrumb = computed(() => [
	...(data.value?.path ?? []).map((p, i) => ({ label: p.name, to: i ? `/s/${token}/${p.id}` : `/s/${token}` })),
	{ label: title.value },
])
const people = ref<NotePerson[]>([])
const readOnly = ref(true)
const { me } = useDriveIdentity()
</script>

<template>
	<div class="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-4">
		<div class="flex items-center gap-3">
			<UBreadcrumb :items="breadcrumb" class="flex-1" />
			<UBadge v-if="me && readOnly" label="View only" icon="i-lucide-eye" color="neutral" variant="subtle" />
			<UAvatarGroup size="sm" :max="5">
				<UTooltip v-for="p in people" :key="p.clientId" :text="p.name">
					<UAvatar :alt="p.name" :style="{ backgroundColor: p.color }" :ui="{ fallback: 'text-white' }" />
				</UTooltip>
			</UAvatarGroup>
		</div>
		<NoteView
			v-if="me"
			v-model:people="people"
			v-model:read-only="readOnly"
			:workspace-id="data!.node.workspaceId"
			:node-id="data!.node.id"
			:parent-id="data!.node.parentId"
			:api="api"
			:link-token="token"
			:note-page="`/s/${token}/n/{node}`"
			:me="me"
			:my-role="data!.node.myRole"
		/>
		<DriveGuestPrompt v-else />
	</div>
</template>
