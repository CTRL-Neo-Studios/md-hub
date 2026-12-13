<script setup lang="ts">
// Pages opened through a share link (`/s/<token>`): no workspace around them, and visitors may have no account.
const { me, signedIn, signIn } = useDriveIdentity()
</script>

<template>
	<div class="flex min-h-svh flex-col">
		<header class="flex h-(--ui-header-height) shrink-0 items-center gap-3 border-b border-default px-4">
			<UIcon name="i-lucide-link" class="size-5 text-muted" />
			<span class="flex-1 truncate text-sm text-muted">Shared with you</span>
			<div v-if="me" class="flex items-center gap-2 text-sm">
				<UAvatar :alt="me.name" size="xs" :style="{ backgroundColor: me.color }" :ui="{ fallback: 'text-white' }" />
				<span>{{ me.name }}</span>
			</div>
			<UButton v-if="!signedIn" label="Sign in" color="neutral" variant="outline" size="sm" @click="signIn" />
		</header>
		<main class="flex flex-1 flex-col">
			<slot />
		</main>
	</div>
</template>
