<script setup lang="ts">
import type { DriveItem } from '#layers/drive/shared/utils/drive'

definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })
useHead({ title: 'Trash' })
const { base } = useDrive()
const { data, status, refresh } = useFetch<DriveItem[]>(() => `${base.value}/trash`)
const actions = useDriveActions(refresh)
</script>

<template>
	<UDashboardPanel>
		<template #header>
			<UDashboardNavbar title="Trash">
				<template #leading>
					<UDashboardSidebarCollapse />
				</template>
			</UDashboardNavbar>
		</template>
		<template #body>
			<DriveNodeTable
				:nodes="data ?? []"
				:loading="status === 'pending'"
				trash
				:background="[[{ label: 'Refresh', icon: 'i-lucide-refresh-cw', onSelect: () => refresh() }]]"
				@restore="actions.restore"
				@delete="actions.delete"
			/>
		</template>
	</UDashboardPanel>
</template>
