<script setup lang="ts">
import { nodeRoleLabels, nodeRoles, type NodeRole } from '#layers/drive/shared/utils/drive'
import { DriveConfirmModal } from '#components'

// The signed-in member's API tokens for this workspace (`/tokens`). Tokens limited to a folder are made through the API.
type TokenView = { id: string, name: string, maxRole: NodeRole, nodeId: string | null, nodeName: string | null, expiresAt: string | null, lastUsedAt: string | null, createdAt: string }

const { base, call } = useDrive()
const { data: tokens, refresh } = useFetch<TokenView[]>(() => `${base.value}/tokens`, { server: false, default: () => [] })
const confirmModal = useOverlay().create(DriveConfirmModal)
const { copy, copied } = useClipboard()

const roleItems = nodeRoles.map(value => ({ label: nodeRoleLabels[value], value }))
const expiryItems = [
	{ label: 'Never expires', value: 0 },
	{ label: '30 days', value: 30 },
	{ label: '90 days', value: 90 },
	{ label: '1 year', value: 365 },
]
const name = ref('')
const maxRole = ref<NodeRole>('commenter')
const days = ref(90)
const secret = ref<string | null>(null)
async function create() {
	const expiresAt = days.value ? new Date(Date.now() + days.value * 86_400_000).toISOString() : null
	const created = await call<{ secret: string }>('/tokens', { method: 'POST', body: { name: name.value, maxRole: maxRole.value, expiresAt } })
	if (!created) return
	secret.value = created.secret
	name.value = ''
	await refresh()
}
async function revoke(token: TokenView) {
	const sure = await confirmModal.open({ title: `Revoke ${token.name}?`, description: 'Programs using it stop working at once.', action: 'Revoke' }).result
	if (sure && await call(`/tokens/${token.id}`, { method: 'DELETE' }) !== false) await refresh()
}
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
</script>

<template>
	<UPageCard title="API tokens" description="Programs and AI agents use a token to read and edit notes as you, never with more access than you have here, and at most the role you pick." variant="subtle">
		<form class="flex flex-wrap gap-2" @submit.prevent="create">
			<UInput v-model="name" placeholder="Token name, e.g. Writing assistant" class="min-w-48 flex-1" aria-label="Token name" />
			<USelect v-model="maxRole" :items="roleItems" value-key="value" class="w-36" aria-label="Highest role" />
			<USelect v-model="days" :items="expiryItems" value-key="value" class="w-36" aria-label="Expiry" />
			<UButton type="submit" label="Create" :disabled="!name.trim()" />
		</form>
		<UAlert
			v-if="secret"
			color="success"
			variant="subtle"
			icon="i-lucide-key-round"
			title="Copy the token now: it is not shown again."
			:close="true"
			@update:open="secret = null"
		>
			<template #description>
				<div class="mt-2 flex gap-2">
					<UInput :model-value="secret" readonly class="flex-1 font-mono" aria-label="New token" />
					<UButton :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" color="neutral" variant="outline" aria-label="Copy token" @click="copy(secret!)" />
				</div>
			</template>
		</UAlert>
		<p v-if="!tokens.length" class="text-sm text-muted">
			No tokens.
		</p>
		<div v-for="t in tokens" :key="t.id" class="flex items-center gap-3">
			<UIcon name="i-lucide-key-round" class="size-5 text-muted" />
			<div class="min-w-0 flex-1">
				<p class="truncate text-sm">
					{{ t.name }}
				</p>
				<p class="truncate text-xs text-muted">
					{{ t.nodeName ? `Only ${t.nodeName}` : 'Whole workspace' }}
					· {{ t.expiresAt ? (new Date(t.expiresAt) < new Date() ? `expired ${when(t.expiresAt)}` : `expires ${when(t.expiresAt)}`) : 'never expires' }}
					· {{ t.lastUsedAt ? `last used ${when(t.lastUsedAt)}` : 'never used' }}
				</p>
			</div>
			<UBadge :label="nodeRoleLabels[t.maxRole]" color="neutral" variant="subtle" />
			<UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Revoke ${t.name}`" @click="revoke(t)" />
		</div>
	</UPageCard>
</template>
