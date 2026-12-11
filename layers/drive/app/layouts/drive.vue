<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'
import { DriveNameModal } from '#components'
import { useAuthSession } from '~/composables/core/useAuthSession'

const { slug, workspace } = useDrive()
await workspace
// A workspace the user is not in answers 404, like one that does not exist.
watch(workspace.error, (error) => {
	if (error) showError({ statusCode: error.statusCode ?? 404, statusMessage: 'Workspace not found' })
}, { immediate: true })
const { data: workspaces, refresh } = useFetch('/api/v1/workspaces', { key: 'workspaces' })
const auth = useAuthSession()
const newWorkspaceModal = useOverlay().create(DriveNameModal)
const toast = useToast()

async function newWorkspace() {
	const name = await newWorkspaceModal.open({ title: 'New workspace', action: 'Create', placeholder: 'Workspace name' }).result
	if (!name) return
	try {
		const created = await $fetch('/api/v1/workspaces', { method: 'POST', body: { name } })
		await refresh()
		await navigateTo(`/w/${created.slug}`)
	} catch (error) {
		toast.add({ color: 'error', title: (error as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Could not create the workspace' })
	}
}

const switcher = computed<DropdownMenuItem[][]>(() => [
	(workspaces.value ?? []).map(w => ({ label: w.name, icon: w.personal ? 'i-lucide-user' : 'i-lucide-building-2', to: `/w/${w.slug}`, active: w.slug === slug.value })),
	[{ label: 'New workspace', icon: 'i-lucide-plus', onSelect: newWorkspace }],
])
const nav = computed<NavigationMenuItem[]>(() => [
	{ label: 'Files', icon: 'i-lucide-folder', to: `/w/${slug.value}`, exact: false },
	{ label: 'Shared with me', icon: 'i-lucide-users', to: `/w/${slug.value}/shared` },
	{ label: 'Trash', icon: 'i-lucide-trash', to: `/w/${slug.value}/trash` },
	{ label: 'Settings', icon: 'i-lucide-settings', to: `/w/${slug.value}/settings` },
])
const userMenu = computed<DropdownMenuItem[][]>(() => [[
	{ label: 'Sign out', icon: 'i-lucide-log-out', color: 'error', onSelect: () => auth.clear() },
]])
</script>

<template>
	<UDashboardGroup>
		<UDashboardSidebar collapsible resizable>
			<template #header="{ collapsed }">
				<UDropdownMenu :items="switcher" class="w-full">
					<UButton
						:label="collapsed ? undefined : workspace.data.value?.name"
						icon="i-lucide-building-2"
						trailing-icon="i-lucide-chevrons-up-down"
						color="neutral"
						variant="ghost"
						block
						class="justify-start"
					/>
				</UDropdownMenu>
			</template>
			<template #default="{ collapsed }">
				<UNavigationMenu :collapsed="collapsed" :items="nav" orientation="vertical" />
			</template>
			<template #footer="{ collapsed }">
				<UDropdownMenu :items="userMenu" class="w-full">
					<UButton
						:label="collapsed ? undefined : auth.user.value?.username"
						:avatar="{ src: auth.user.value?.avatarUrl ?? undefined, icon: 'i-lucide-user' }"
						color="neutral"
						variant="ghost"
						block
						class="justify-start"
					/>
				</UDropdownMenu>
			</template>
		</UDashboardSidebar>
		<slot />
	</UDashboardGroup>
</template>
