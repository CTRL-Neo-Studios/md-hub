<script setup lang="ts">
definePageMeta({ middleware: ['signin-if-session-invalid'] })
await navigateTo('/w', { replace: true })
</script>

<template>
	<UMain />
</template>
