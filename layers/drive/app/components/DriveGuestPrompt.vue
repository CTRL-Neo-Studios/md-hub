<script setup lang="ts">
// Shown before a visitor without an account joins a shared file: the name and colour others see.
const { fetch } = useUserSession()
const { signIn } = useDriveIdentity()
const toast = useToast()

const name = ref('')
// Picked during server rendering and carried to the browser, so both render the same choice.
const color = useState<string>('guest-color', () => personColors[Math.floor(Math.random() * personColors.length)]!)
async function save() {
	try {
		await $fetch('/api/v1/guest', { method: 'POST', body: { name: name.value, color: color.value } })
		await fetch()
	} catch {
		toast.add({ color: 'error', icon: 'i-lucide-circle-alert', title: 'Could not save your name' })
	}
}
</script>

<template>
	<div class="flex flex-1 items-center justify-center p-4">
		<UPageCard class="w-full max-w-sm" title="Who are you?" description="Others with this file open see you under this name.">
			<form class="flex flex-col gap-4" @submit.prevent="save">
				<UFormField label="Your name">
					<UInput v-model="name" maxlength="40" autofocus class="w-full" />
				</UFormField>
				<fieldset class="flex flex-col gap-2">
					<legend class="mb-2 text-sm font-medium">Your colour</legend>
					<div class="flex gap-2">
						<label v-for="(c, i) in personColors" :key="c" class="cursor-pointer">
							<input v-model="color" type="radio" name="color" :value="c" class="peer sr-only" :aria-label="`Colour ${i + 1}`">
							<span
								class="block size-7 rounded-full ring-offset-2 ring-offset-(--ui-bg) peer-checked:ring-2 peer-checked:ring-(--ui-text) peer-focus-visible:outline-2"
								:style="{ backgroundColor: c }"
							/>
						</label>
					</div>
				</fieldset>
				<UButton type="submit" label="Continue" block :disabled="!name.trim()" />
				<UButton label="Sign in instead" color="neutral" variant="ghost" block @click="signIn" />
			</form>
		</UPageCard>
	</div>
</template>
