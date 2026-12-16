<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem, DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'
import { DriveNameModal } from '#components'
import { useAuthSession } from '~/composables/core/useAuthSession'

const { slug, base, workspace, openPath, settingsLinks } = useDrive()
await workspace
// A workspace the user is not in answers 404, like one that does not exist.
watch(workspace.error, (error) => {
	if (error) showError({ statusCode: error.statusCode ?? 404, statusMessage: 'Workspace not found' })
}, { immediate: true })
const { data: workspaces, refresh } = useFetch('/api/v1/workspaces', { key: 'workspaces' })
const auth = useAuthSession()
const colorMode = useColorMode()
const newWorkspaceModal = useOverlay().create(DriveNameModal)
const toast = useToast()
// The sidebar as a drawer on small screens: closed when a link in it is followed.
const open = ref(false)
const close = () => (open.value = false)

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

const workspaceIcon = (personal: boolean) => (personal ? 'i-lucide-user' : 'i-lucide-building-2')
const switcher = computed<DropdownMenuItem[][]>(() => [
	(workspaces.value ?? []).map(w => ({ label: w.name, icon: workspaceIcon(w.personal), to: `/w/${w.slug}`, active: w.slug === slug.value, onSelect: close })),
	[{ label: 'New workspace', icon: 'i-lucide-circle-plus', onSelect: newWorkspace }],
])
const nav = computed<NavigationMenuItem[]>(() => [
	{ label: 'Files', icon: 'i-lucide-folder', to: `/w/${slug.value}`, exact: false, onSelect: close },
	{ label: 'Shared with me', icon: 'i-lucide-users', to: `/w/${slug.value}/shared`, onSelect: close },
	{ label: 'Trash', icon: 'i-lucide-trash', to: `/w/${slug.value}/trash`, onSelect: close },
	{
		label: 'Settings', icon: 'i-lucide-settings', to: `/w/${slug.value}/settings`, type: 'trigger', defaultOpen: true,
		children: settingsLinks.value.map(({ icon: _icon, ...link }) => ({ ...link, onSelect: close })),
	},
])

const appearance = (value: 'system' | 'light' | 'dark', label: string, icon: string): DropdownMenuItem => ({
	label, icon, type: 'checkbox', checked: colorMode.preference === value,
	onSelect: (e: Event) => {
		e.preventDefault()
		colorMode.preference = value
	},
})
const userMenu = computed<DropdownMenuItem[][]>(() => [
	[{ type: 'label', label: auth.user.value?.username, description: auth.user.value?.email, avatar: { src: auth.user.value?.avatarUrl ?? undefined, icon: 'i-lucide-user' } }],
	[{ label: 'Workspace settings', icon: 'i-lucide-settings', to: `/w/${slug.value}/settings` }],
	[{ label: 'Appearance', icon: 'i-lucide-sun-moon', children: [
		appearance('system', 'System', 'i-lucide-monitor'),
		appearance('light', 'Light', 'i-lucide-sun'),
		appearance('dark', 'Dark', 'i-lucide-moon'),
	] }],
	[{ label: 'Sign out', icon: 'i-lucide-log-out', color: 'error', onSelect: () => auth.clear() }],
])

// Search (⌘K): pages, the workspace's notes, other workspaces. Notes load when the search first opens.
const searchOpen = ref(false)
type NoteRef = { id: string, name: string, mimeType: string }
const { data: notes, execute: loadNotes } = useFetch<NoteRef[]>(() => `${base.value}/files`, {
	query: { type: 'text/markdown' }, immediate: false, server: false, watch: false, default: () => [],
})
watch(searchOpen, value => value && loadNotes())
watch(slug, () => (notes.value = []))
const searchGroups = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => [
	{ id: 'pages', label: 'Go to', items: [
		...nav.value.filter(n => !n.children).map(n => ({ label: n.label, icon: n.icon, to: n.to as string })),
		...settingsLinks.value.map(n => ({ label: `Settings: ${n.label}`, icon: n.icon, to: n.to as string })),
	] },
	{ id: 'notes', label: 'Notes', items: notes.value.map(n => ({ label: n.name.replace(/\.md$/i, ''), icon: 'i-lucide-file-text', to: openPath({ ...n, kind: 'file' }) })) },
	{ id: 'workspaces', label: 'Workspaces', items: (workspaces.value ?? []).filter(w => w.slug !== slug.value).map(w => ({ label: w.name, icon: workspaceIcon(w.personal), to: `/w/${w.slug}` })) },
])
</script>

<template>
	<UDashboardGroup unit="rem">
		<UDashboardSidebar
			v-model:open="open"
			collapsible
			resizable
			class="bg-elevated/25"
			:ui="{ footer: 'lg:border-t lg:border-default' }"
		>
			<template #header="{ collapsed }">
				<UDropdownMenu
					:items="switcher"
					:content="{ align: 'center', collisionPadding: 12 }"
					:ui="{ content: collapsed ? 'w-48' : 'w-(--reka-dropdown-menu-trigger-width)' }"
					class="w-full"
				>
					<UButton
						:label="collapsed ? undefined : workspace.data.value?.name"
						:icon="workspaceIcon(!!workspace.data.value?.personal)"
						:trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
						color="neutral"
						variant="ghost"
						block
						:square="collapsed"
						class="data-[state=open]:bg-elevated"
						:class="[!collapsed && 'py-2']"
						:ui="{ trailingIcon: 'text-dimmed' }"
					/>
				</UDropdownMenu>
			</template>
			<template #default="{ collapsed }">
				<UDashboardSearchButton :collapsed="collapsed" class="bg-transparent ring-default" />
				<UNavigationMenu :collapsed="collapsed" :items="nav" orientation="vertical" tooltip popover />
			</template>
			<template #footer="{ collapsed }">
				<UDropdownMenu
					:items="userMenu"
					:content="{ align: 'center', collisionPadding: 12 }"
					:ui="{ content: collapsed ? 'w-48' : 'w-(--reka-dropdown-menu-trigger-width)' }"
					class="w-full"
				>
					<UButton
						:label="collapsed ? undefined : auth.user.value?.username"
						:avatar="{ src: auth.user.value?.avatarUrl ?? undefined, icon: 'i-lucide-user' }"
						:trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
						color="neutral"
						variant="ghost"
						block
						:square="collapsed"
						class="data-[state=open]:bg-elevated"
						:ui="{ trailingIcon: 'text-dimmed' }"
					/>
				</UDropdownMenu>
			</template>
		</UDashboardSidebar>

		<UDashboardSearch v-model:open="searchOpen" :groups="searchGroups" placeholder="Search notes and pages…" />

		<slot />
	</UDashboardGroup>
</template>
