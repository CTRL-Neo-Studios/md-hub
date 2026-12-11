<script setup lang="ts">
definePageMeta({ layout: 'drive', middleware: ['signin-if-session-invalid'] })
useHead({ title: 'Files' })
</script>

<template>
	<DriveBrowser :folder-id="null" />
</template>
