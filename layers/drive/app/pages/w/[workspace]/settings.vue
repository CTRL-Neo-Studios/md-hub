<script setup lang="ts">
import type { MembersView, WorkspacePolicies, WorkspaceRole } from '#layers/drive/shared/utils/drive'
import { DriveConfirmModal } from '#components'
import { useAuthSession } from '~/composables/core/useAuthSession'

definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })
useHead({ title: 'Settings' })

const { slug, base, workspace, myRole, call } = useDrive()
const me = useAuthSession().user
const isAdmin = computed(() => myRole.value === 'owner' || myRole.value === 'admin')
const { data: people, refresh } = useFetch<MembersView>(() => `${base.value}/members`, { immediate: myRole.value !== 'guest' })
const confirmModal = useOverlay().create(DriveConfirmModal)
const toast = useToast()

// Admins cannot hand out ownership; only owners can. New guests need their policy on.
const roleItems = computed(() => workspaceRoles
	.filter(r => r !== 'owner' || myRole.value === 'owner')
	.map(value => ({ label: workspaceRoleLabels[value], value })))
const addRoleItems = computed(() => roleItems.value.filter(r => r.value !== 'guest' || workspace.data.value?.policies.externalGuests))

const email = ref('')
const role = ref<WorkspaceRole>('member')
async function add() {
	const result = await call<{ added: 'member' | 'invite' }>('/members', { method: 'POST', body: { email: email.value, role: role.value } })
	if (!result) return
	toast.add({ color: 'success', title: result.added === 'member' ? 'Member added' : 'Invitation saved: it is accepted when they sign in with a verified email' })
	email.value = ''
	await refresh()
}
async function changeRole(userId: string, value: WorkspaceRole) {
	await call(`/members/${userId}`, { method: 'PATCH', body: { role: value } })
	await refresh()
}
async function remove(userId: string, name: string) {
	const leaving = userId === me.value?.id
	const sure = await confirmModal.open({
		title: leaving ? 'Leave this workspace?' : `Remove ${name}?`,
		description: leaving ? 'You lose access to everything in it.' : 'They lose access to everything in this workspace.',
		action: leaving ? 'Leave' : 'Remove',
	}).result
	if (!sure) return
	if (await call(`/members/${userId}`, { method: 'DELETE' }) === false) return
	if (leaving) {
		await refreshNuxtData('workspaces')
		return navigateTo('/w')
	}
	await refresh()
}
async function cancelInvite(id: string) {
	await call(`/invites/${id}`, { method: 'DELETE' })
	await refresh()
}

const policyItems: { key: keyof WorkspacePolicies, label: string, description: string }[] = [
	{ key: 'guestLinks', label: 'Share links', description: 'Owners of a file or folder can share it with anyone who has the link. Turning this off stops every link.' },
	{ key: 'anonymousEdit', label: 'Edit without an account', description: 'Links that allow commenting or editing also work for people who are not signed in. When off, they can only view.' },
	{ key: 'externalGuests', label: 'Guests', description: 'People can be added by email as guests: they see only what is shared with them, and not the member list.' },
	{ key: 'publish', label: 'Publishing', description: 'Owners of a note can publish it as a public web page. Turning this off takes every page down.' },
]
async function setPolicy(key: keyof WorkspacePolicies, value: boolean) {
	if (await call('', { method: 'PATCH', body: { policies: { [key]: value } } })) await workspace.refresh()
}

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
	<UDashboardPanel>
		<template #header>
			<UDashboardNavbar title="Settings">
				<template #leading>
					<UDashboardSidebarCollapse />
				</template>
			</UDashboardNavbar>
		</template>
		<template #body>
			<div class="flex max-w-3xl flex-col gap-6">
				<UPageCard v-if="myRole !== 'guest'" title="Members" :description="`People in ${workspace.data.value?.name}.`" variant="subtle">
					<form v-if="isAdmin" class="flex gap-2" @submit.prevent="add">
						<UInput v-model="email" type="email" placeholder="Email address" class="flex-1" />
						<USelect v-model="role" :items="addRoleItems" value-key="value" class="w-32" />
						<UButton type="submit" label="Add" :disabled="!email" />
					</form>
					<div v-for="m in people?.members" :key="m.userId" class="flex items-center gap-3">
						<UAvatar :src="m.avatarUrl ?? undefined" :alt="m.username" size="sm" />
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm">{{ m.username }}</p>
							<p class="truncate text-xs text-muted">{{ m.email }}</p>
						</div>
						<USelect
							v-if="isAdmin && (m.role !== 'owner' || myRole === 'owner')"
							:model-value="m.role"
							:items="roleItems"
							value-key="value"
							class="w-32"
							@update:model-value="changeRole(m.userId, $event as WorkspaceRole)"
						/>
						<UBadge v-else :label="workspaceRoleLabels[m.role]" color="neutral" variant="subtle" />
						<UButton
							v-if="m.userId === me?.id || (isAdmin && (m.role !== 'owner' || myRole === 'owner'))"
							:icon="m.userId === me?.id ? 'i-lucide-log-out' : 'i-lucide-x'"
							color="neutral"
							variant="ghost"
							:aria-label="m.userId === me?.id ? 'Leave workspace' : `Remove ${m.username}`"
							@click="remove(m.userId, m.username)"
						/>
					</div>
					<template v-if="people?.invites.length">
						<USeparator label="Invited" />
						<div v-for="i in people.invites" :key="i.id" class="flex items-center gap-3">
							<UAvatar icon="i-lucide-mail" size="sm" />
							<span class="flex-1 truncate text-sm">{{ i.email }}</span>
							<UBadge :label="workspaceRoleLabels[i.role]" color="neutral" variant="subtle" />
							<UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Cancel invitation for ${i.email}`" @click="cancelInvite(i.id)" />
						</div>
					</template>
				</UPageCard>

				<DriveTokens />

				<UPageCard v-if="isAdmin" title="Workspace" :description="`Address: /w/${slug}`" variant="subtle">
					<form class="flex gap-2" @submit.prevent="rename">
						<UInput v-model="name" class="flex-1" />
						<UButton type="submit" label="Rename" color="neutral" variant="outline" :disabled="!name.trim() || name === workspace.data.value?.name" />
					</form>
					<div v-if="myRole === 'owner'">
						<UButton label="Delete workspace" icon="i-lucide-trash-2" color="error" variant="soft" @click="destroy" />
					</div>
				</UPageCard>

				<UPageCard v-if="isAdmin" title="Sharing outside the workspace" description="All off unless turned on here." variant="subtle">
					<USwitch
						v-for="p in policyItems"
						:key="p.key"
						:model-value="!!workspace.data.value?.policies[p.key]"
						:label="p.label"
						:description="p.description"
						@update:model-value="setPolicy(p.key, $event)"
					/>
				</UPageCard>
			</div>
		</template>
	</UDashboardPanel>
</template>
