<script setup lang="ts">
import { DriveConfirmModal } from '#components'

useHead({ title: 'Settings' })
const { slug, workspace, myRole, isAdmin, call } = useDrive()
const confirmModal = useOverlay().create(DriveConfirmModal)

const name = ref(workspace.data.value?.name ?? '')
watch(() => workspace.data.value?.name, value => (name.value = value ?? ''))
async function rename() {
	await call('', { method: 'PATCH', body: { name: name.value } })
	await Promise.all([workspace.refresh(), refreshNuxtData('workspaces')])
}
async function destroy() {
	const sure = await confirmModal.open({
		title: `Delete ${workspace.data.value?.name}?`,
		description: 'Every folder and file in it is deleted for good, for everyone. This cannot be undone.',
		action: 'Delete workspace',
	}).result
	if (!sure) return
	await call('', { method: 'DELETE' })
	await refreshNuxtData('workspaces')
	await navigateTo('/w')
}
</script>

<template>
	<div class="flex flex-col gap-4 sm:gap-6">
	<UPageCard title="Workspace" :description="`Address: /w/${slug}`" variant="subtle">
		<form class="flex gap-2" @submit.prevent="rename">
			<UInput v-model="name" class="flex-1" :disabled="!isAdmin" aria-label="Workspace name" />
			<UButton v-if="isAdmin" type="submit" label="Rename" color="neutral" variant="outline" :disabled="!name.trim() || name === workspace.data.value?.name" />
		</form>
		<p v-if="!isAdmin" class="text-sm text-muted">
			Only owners and admins can change the workspace.
		</p>
	</UPageCard>

	<UPageCard v-if="myRole === 'owner'" title="Delete workspace" description="Deletes every folder and file in it, for everyone." variant="subtle">
		<div>
			<UButton label="Delete workspace" icon="i-lucide-trash-2" color="error" variant="soft" @click="destroy" />
		</div>
	</UPageCard>
	</div>
</template>
