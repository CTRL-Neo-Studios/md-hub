<script setup lang="ts">
import type { DriveItem, LinkRole, LinkView, MembersView, NodeRole } from '#layers/drive/shared/utils/drive'

const props = defineProps<{ node: DriveItem }>()
const emit = defineEmits<{ close: [] }>()
const { base, call, workspace } = useDrive()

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

// --- share links -----------------------------------------------------------------------------------
const policies = computed(() => workspace.data.value?.policies ?? {})
const linksPath = `/nodes/${props.node.id}/links`
const { data: links, refresh: refreshLinks } = useFetch<LinkView[]>(() => `${base.value}${linksPath}`)
const linkRoleItems = linkRoles.map(value => ({ label: nodeRoleLabels[value], value }))
const expiryItems = [
	{ label: 'Never expires', value: 0 },
	{ label: 'Expires in 1 day', value: 1 },
	{ label: 'Expires in 7 days', value: 7 },
	{ label: 'Expires in 30 days', value: 30 },
]
const linkRole = ref<LinkRole>('viewer')
const linkDays = ref(0)
/** The link just created: its token is not shown again. */
const newLink = ref<string>()
const { copy, copied } = useClipboard()
async function createLink() {
	const expiresAt = linkDays.value ? new Date(Date.now() + linkDays.value * 86_400_000).toISOString() : null
	const created = await call<{ token: string }>(linksPath, { method: 'POST', body: { role: linkRole.value, expiresAt } })
	if (!created) return
	newLink.value = `${location.origin}/s/${created.token}`
	await copy(newLink.value)
	await refreshLinks()
}
async function revokeLink(id: string) {
	await call(`${linksPath}/${id}`, { method: 'DELETE' })
	newLink.value = undefined
	await refreshLinks()
}
const expiry = (link: LinkView) => !link.expiresAt
	? 'never expires'
	: new Date(link.expiresAt) < new Date() ? 'expired' : `expires ${new Date(link.expiresAt).toLocaleDateString()}`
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

				<USeparator label="Anyone with the link" />
				<p v-if="!policies.guestLinks" class="text-sm text-muted">
					Share links are off in this workspace. Workspace owners and admins can turn them on in Settings.
				</p>
				<template v-else>
					<div class="flex gap-2">
						<USelect v-model="linkRole" :items="linkRoleItems" value-key="value" class="w-36" />
						<USelect v-model="linkDays" :items="expiryItems" value-key="value" class="flex-1" />
						<UButton label="Create link" icon="i-lucide-link" @click="createLink" />
					</div>
					<p v-if="linkRole !== 'viewer' && !policies.anonymousEdit" class="text-xs text-muted">
						People who are not signed in can only view; commenting and editing through the link need an account.
					</p>
					<div v-if="newLink" class="flex flex-col gap-1">
						<div class="flex gap-2">
							<UInput :model-value="newLink" readonly class="flex-1" aria-label="New link" />
							<UButton :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" color="neutral" variant="outline" aria-label="Copy link" @click="copy(newLink)" />
						</div>
						<p class="text-xs text-muted">Copy it now: the link is not shown again.</p>
					</div>
				</template>
				<div v-for="l in links" :key="l.id" class="flex items-center gap-3">
					<UAvatar icon="i-lucide-link" size="sm" />
					<div class="min-w-0 flex-1">
						<p class="text-sm">{{ nodeRoleLabels[l.role] }} link, {{ expiry(l) }}</p>
						<p class="truncate text-xs text-muted">Created {{ new Date(l.createdAt).toLocaleDateString() }}{{ l.createdBy ? ` by ${l.createdBy}` : '' }}</p>
					</div>
					<UButton label="Revoke" color="error" variant="ghost" @click="revokeLink(l.id)" />
				</div>
			</div>
		</template>
	</UModal>
</template>
