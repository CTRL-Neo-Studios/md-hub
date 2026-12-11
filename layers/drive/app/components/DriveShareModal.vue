<script setup lang="ts">
import type { DriveItem, MembersView, NodeRole } from '#layers/drive/shared/utils/drive'

const props = defineProps<{ node: DriveItem }>()
const emit = defineEmits<{ close: [] }>()
const { base, call } = useDrive()

type Grant = { id: string, subjectType: 'member' | 'all_members', role: NodeRole, userId: string | null, username: string | null, email: string | null, avatarUrl: string | null }
const grantsPath = `/nodes/${props.node.id}/grants`
const { data: grants, refresh } = useFetch<Grant[]>(() => `${base.value}${grantsPath}`)
const { data: people } = useFetch<MembersView>(() => `${base.value}/members`)

const roleItems = nodeRoles.map(value => ({ label: nodeRoleLabels[value], value }))
const everyone = computed(() => grants.value?.find(g => g.subjectType === 'all_members'))
const members = computed(() => grants.value?.filter(g => g.subjectType === 'member') ?? [])
const candidates = computed(() => (people.value?.members ?? [])
	.filter(m => !members.value.some(g => g.userId === m.userId))
	.map(m => ({ label: `${m.username} (${m.email})`, value: m.userId })))

const newUserId = ref<string>()
const newRole = ref<NodeRole>('viewer')

async function grant(body: { subjectType: 'member', userId: string, role: NodeRole } | { subjectType: 'all_members', role: NodeRole }) {
	await call(grantsPath, { method: 'POST', body })
	await refresh()
}
async function revoke(id: string) {
	await call(`${grantsPath}/${id}`, { method: 'DELETE' })
	await refresh()
}
async function add() {
	if (!newUserId.value) return
	await grant({ subjectType: 'member', userId: newUserId.value, role: newRole.value })
	newUserId.value = undefined
}
async function setEveryone(role: NodeRole | 'none') {
	if (role !== 'none') await grant({ subjectType: 'all_members', role })
	else if (everyone.value) await revoke(everyone.value.id)
}
</script>

<template>
	<UModal :title="`Share ${node.name}`" description="Access set here also applies to everything inside a folder." :close="{ onClick: () => emit('close') }">
		<template #body>
			<div class="flex flex-col gap-4">
				<div class="flex gap-2">
					<USelectMenu v-model="newUserId" :items="candidates" value-key="value" placeholder="Add a workspace member" class="flex-1" />
					<USelect v-model="newRole" :items="roleItems" value-key="value" class="w-36" />
					<UButton label="Add" :disabled="!newUserId" @click="add" />
				</div>

				<div class="flex items-center gap-3">
					<UAvatar icon="i-lucide-users" size="sm" />
					<span class="flex-1 text-sm">Everyone in the workspace</span>
					<USelect
						:model-value="everyone?.role ?? 'none'"
						:items="[{ label: 'No access', value: 'none' }, ...roleItems]"
						value-key="value"
						class="w-36"
						@update:model-value="setEveryone($event as NodeRole | 'none')"
					/>
				</div>

				<div v-for="g in members" :key="g.id" class="flex items-center gap-3">
					<UAvatar :src="g.avatarUrl ?? undefined" :alt="g.username ?? ''" size="sm" />
					<div class="flex-1 min-w-0">
						<p class="text-sm truncate">{{ g.username }}</p>
						<p class="text-xs text-muted truncate">{{ g.email }}</p>
					</div>
					<USelect
						:model-value="g.role"
						:items="roleItems"
						value-key="value"
						class="w-36"
						@update:model-value="grant({ subjectType: 'member', userId: g.userId!, role: $event as NodeRole })"
					/>
					<UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Remove ${g.username}`" @click="revoke(g.id)" />
				</div>
			</div>
		</template>
	</UModal>
</template>
