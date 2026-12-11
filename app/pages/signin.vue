<script setup lang="ts">
useHead({ title: "Sign In/Sign Up" });

definePageMeta({
	middleware: ["home-if-session-valid"],
});

const providerName = useRuntimeConfig().public.oidcProviderName;
const route = useRoute();
const error = computed(() => typeof route.query.error === "string" ? route.query.error : undefined);
</script>

<template>
	<UMain class="flex flex-col items-center justify-center gap-4 p-4">
		<UPageCard class="w-full max-w-md">
			<UAlert v-if="error" class="mb-4" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
			<UAuthForm
				title="Sign In/Sign Up"
				description="Sign in/Sign up to an account to continue."
				icon="i-lucide-log-in"
				:providers="[
					{
						label: `Continue with ${providerName}`,
						icon: 'i-lucide-key-round',
						to: '/api/v1/auth/oidc',
						external: true,
					},
				]"
			/>
		</UPageCard>
	</UMain>
</template>
