<script setup lang="ts">
import type { MembersView, WorkspaceRole } from '#layers/drive/shared/utils/drive'
import { DriveConfirmModal } from '#components'
import { useAuthSession } from '~/composables/core/useAuthSession'

useHead({ title: 'Members' })
const { base, workspace, myRole, isAdmin, call } = useDrive()
const me = useAuthSession().user
// Guests do not see the member list (the server refuses it).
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
</script>

<template>
	<UPageCard title="Members" :description="`People in ${workspace.data.value?.name}.`" variant="subtle">
		<p v-if="myRole === 'guest'" class="text-sm text-muted">
			Guests do not see the member list.
		</p>
		<form v-if="isAdmin" class="flex gap-2" @submit.prevent="add">
			<UInput v-model="email" type="email" placeholder="Email address" class="flex-1" />
			<USelect v-model="role" :items="addRoleItems" value-key="value" class="w-32" />
			<UButton type="submit" label="Add" :disabled="!email" />
		</form>
		<div v-for="m in people?.members" :key="m.userId" class="flex items-center gap-3">
			<UAvatar :src="m.avatarUrl ?? undefined" :alt="m.username" size="sm" />
			<div class="min-w-0 flex-1">
				<p class="truncate text-sm">
					{{ m.username }}
				</p>
				<p class="truncate text-xs text-muted">
					{{ m.email }}
				</p>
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
</template>
