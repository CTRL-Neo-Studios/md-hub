<script setup lang="ts">
import type { WorkspacePolicies } from '#layers/drive/shared/utils/drive'

useHead({ title: 'Sharing settings' })
const { workspace, isAdmin, call } = useDrive()

const policyItems: { key: keyof WorkspacePolicies, label: string, description: string }[] = [
	{ key: 'guestLinks', label: 'Share links', description: 'Owners of a file or folder can share it with anyone who has the link. Turning this off stops every link.' },
	{ key: 'anonymousEdit', label: 'Edit without an account', description: 'Links that allow commenting or editing also work for people who are not signed in. When off, they can only view.' },
	{ key: 'externalGuests', label: 'Guests', description: 'People can be added by email as guests: they see only what is shared with them, and not the member list.' },
	{ key: 'publish', label: 'Publishing', description: 'Owners of a note can publish it as a public web page. Turning this off takes every page down.' },
]
async function setPolicy(key: keyof WorkspacePolicies, value: boolean) {
	if (await call('', { method: 'PATCH', body: { policies: { [key]: value } } })) await workspace.refresh()
}
</script>

<template>
	<UPageCard title="Sharing outside the workspace" description="All off unless turned on here." variant="subtle">
		<template v-if="isAdmin">
			<USwitch
				v-for="p in policyItems"
				:key="p.key"
				:model-value="!!workspace.data.value?.policies[p.key]"
				:label="p.label"
				:description="p.description"
				@update:model-value="setPolicy(p.key, $event)"
			/>
		</template>
		<p v-else class="text-sm text-muted">
			Only owners and admins can change these.
		</p>
	</UPageCard>
</template>
