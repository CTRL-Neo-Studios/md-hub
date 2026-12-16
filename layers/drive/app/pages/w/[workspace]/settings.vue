<script setup lang="ts">
// Settings, one page per section (General, Members, Sharing, API tokens) under a shared toolbar.
definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })
const { settingsLinks } = useDrive()
</script>

<template>
	<UDashboardPanel :ui="{ body: 'lg:py-12' }">
		<template #header>
			<UDashboardNavbar title="Settings">
				<template #leading>
					<UDashboardSidebarCollapse />
				</template>
			</UDashboardNavbar>
			<UDashboardToolbar>
				<!-- `-mx-1` lines the menu up with the sidebar toggle above it. -->
				<UNavigationMenu :items="settingsLinks" highlight class="-mx-1 flex-1" />
			</UDashboardToolbar>
		</template>
		<template #body>
			<div class="mx-auto flex w-full flex-col gap-4 sm:gap-6 lg:max-w-2xl">
				<NuxtPage />
			</div>
		</template>
	</UDashboardPanel>
</template>
