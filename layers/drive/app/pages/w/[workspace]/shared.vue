<script setup lang="ts">
import type { DriveItem } from '#layers/drive/shared/utils/drive'

definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })
useHead({ title: 'Shared with me' })
const { base } = useDrive()
const { data, status, refresh } = useFetch<DriveItem[]>(() => `${base.value}/shared`)
const actions = useDriveActions(refresh)
</script>

<template>
	<UDashboardPanel>
		<template #header>
			<UDashboardNavbar title="Shared with me">
				<template #leading>
					<UDashboardSidebarCollapse />
				</template>
			</UDashboardNavbar>
		</template>
		<template #body>
			<p class="text-sm text-muted">Shared with you on their own, without access to the folder they are in.</p>
			<DriveNodeTable
				:nodes="data ?? []"
				:loading="status === 'pending'"
				:background="[[{ label: 'Refresh', icon: 'i-lucide-refresh-cw', onSelect: () => refresh() }]]"
				@rename="actions.rename"
				@move="actions.move"
				@share="actions.share"
				@trash="actions.trash"
			/>
		</template>
	</UDashboardPanel>
</template>
