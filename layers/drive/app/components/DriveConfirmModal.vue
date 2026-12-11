<script setup lang="ts">
defineProps<{ title: string, description: string, action: string }>()
const emit = defineEmits<{ close: [confirmed: boolean] }>()
</script>

<template>
	<UModal :title="title" :description="description" :close="{ onClick: () => emit('close', false) }">
		<template #footer>
			<div class="flex w-full justify-end gap-2">
				<UButton label="Cancel" color="neutral" variant="outline" @click="emit('close', false)" />
				<UButton :label="action" color="error" @click="emit('close', true)" />
			</div>
		</template>
	</UModal>
</template>
