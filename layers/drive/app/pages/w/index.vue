<script setup lang="ts">
definePageMeta({ middleware: ['signin-if-session-invalid'] })
useHead({ title: 'Workspaces' })

const { data: workspaces } = await useFetch('/api/v1/workspaces', { key: 'workspaces' })
if (workspaces.value?.length) await navigateTo(`/w/${workspaces.value[0]!.slug}`, { replace: true })

const name = ref('')
const error = ref<string>()
async function create() {
	try {
		const created = await $fetch('/api/v1/workspaces', { method: 'POST', body: { name: name.value } })
		await navigateTo(`/w/${created.slug}`)
	} catch (e) {
		error.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Could not create the workspace'
	}
}
</script>

<template>
	<UMain class="flex items-center justify-center p-4">
		<UPageCard title="Create a workspace" description="You are not in any workspace yet. Create one, or ask someone to invite you." class="w-full max-w-md">
			<form class="flex flex-col gap-3" @submit.prevent="create">
				<UInput v-model="name" placeholder="Workspace name" autofocus />
				<UAlert v-if="error" color="error" variant="subtle" :title="error" />
				<UButton type="submit" label="Create" :disabled="!name.trim()" block />
			</form>
		</UPageCard>
	</UMain>
</template>
