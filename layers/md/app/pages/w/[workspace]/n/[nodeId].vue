<script setup lang="ts">
import type { DriveItem } from '#layers/drive/shared/utils/drive'
import type { NotePerson } from '#layers/md/app/utils/presence'

definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })

const route = useRoute()
const { slug, base } = useDrive()
type Note = { node: DriveItem & { workspaceId: string }, path: { id: string, name: string }[] }
const { data, error } = await useFetch<Note>(() => `${base.value}/nodes/${route.params.nodeId}`)
if (error.value && error.value.statusCode !== 404) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage, fatal: true })
if (!data.value || data.value.node.mimeType !== 'text/markdown') throw createError({ statusCode: 404, statusMessage: 'Note not found', fatal: true })

const title = computed(() => data.value?.node.name.replace(/\.md$/i, '') ?? '')
useHead({ title })
const breadcrumb = computed(() => [
	{ label: 'Files', icon: 'i-lucide-house', to: `/w/${slug.value}` },
	...(data.value?.path ?? []).map(p => ({ label: p.name, to: `/w/${slug.value}/f/${p.id}` })),
	{ label: title.value },
])
const people = ref<NotePerson[]>([])
const readOnly = ref(true)
const { me } = useDriveIdentity()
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
					<UBadge v-if="readOnly" label="View only" icon="i-lucide-eye" color="neutral" variant="subtle" />
					<NotePublish v-if="data" :node-id="data.node.id" :can-publish="data.node.myRole === 'owner'" />
					<UAvatarGroup size="sm" :max="5">
						<UTooltip v-for="p in people" :key="p.clientId" :text="p.name">
							<UAvatar :alt="p.name" :style="{ backgroundColor: p.color }" :ui="{ fallback: 'text-white' }" />
						</UTooltip>
					</UAvatarGroup>
				</template>
			</UDashboardNavbar>
		</template>
		<template #body>
			<div class="mx-auto w-full max-w-6xl">
				<NoteView
					v-if="data && me"
					v-model:people="people"
					v-model:read-only="readOnly"
					:workspace-id="data.node.workspaceId"
					:node-id="data.node.id"
					:parent-id="data.node.parentId"
					:api="base"
					:note-page="`/w/${slug}/n/{node}`"
					:me="me"
					:my-role="data.node.myRole"
				/>
			</div>
		</template>
	</UDashboardPanel>
</template>
