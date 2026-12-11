<script setup lang="ts">
import type { NuxtError } from '#app'

defineProps<{ error: NuxtError }>()
</script>

<template>
<!--	<LayoutHeader />-->
	<UError
		:error="error"
		:ui="{
			statusMessage: 'font-brand',
			statusCode: 'font-mono text-2xl text-dimmed',
		}"
	/>
</template>

<style scoped>

</style>
