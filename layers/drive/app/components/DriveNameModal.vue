<script setup lang="ts">
const props = defineProps<{ title: string, action: string, initial?: string, placeholder?: string }>()
const emit = defineEmits<{ close: [name: string | null] }>()
const name = ref(props.initial ?? '')
const submit = () => name.value.trim() && emit('close', name.value.trim())
</script>

<template>
	<UModal :title="title" :close="{ onClick: () => emit('close', null) }">
		<template #body>
			<form id="drive-name-form" @submit.prevent="submit">
				<UInput v-model="name" :placeholder="placeholder" autofocus class="w-full" />
			</form>
		</template>
		<template #footer>
			<div class="flex w-full justify-end gap-2">
				<UButton label="Cancel" color="neutral" variant="outline" @click="emit('close', null)" />
				<UButton type="submit" form="drive-name-form" :label="action" :disabled="!name.trim()" />
			</div>
		</template>
	</UModal>
</template>
