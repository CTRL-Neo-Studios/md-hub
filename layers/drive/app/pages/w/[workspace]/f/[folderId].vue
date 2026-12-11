<script setup lang="ts">
definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })
useHead({ title: 'Files' })
const route = useRoute()
</script>

<template>
	<DriveBrowser :key="String(route.params.folderId)" :folder-id="String(route.params.folderId)" />
</template>
