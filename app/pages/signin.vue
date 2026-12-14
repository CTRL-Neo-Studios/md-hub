<script setup lang="ts">
useHead({ title: "Sign In/Sign Up" });

definePageMeta({
	middleware: ["home-if-session-valid"],
});

const providerName = useRuntimeConfig().public.oidcProviderName;
const route = useRoute();
const error = computed(() => typeof route.query.error === "string" ? route.query.error : undefined);
// Back to the page that sent the visitor here (a share link, say), after signing in.
const redirect = typeof route.query.redirect === "string" ? `?redirect=${encodeURIComponent(route.query.redirect)}` : "";
const { data: configured } = await useFetch("/api/v1/auth/providers", { default: () => [] });
const providers = computed(() => configured.value.map(p => p === "github"
	? { label: "Continue with GitHub", icon: "i-simple-icons-github", to: `/api/v1/auth/github${redirect}`, external: true }
	: { label: `Continue with ${providerName}`, icon: "i-lucide-key-round", to: `/api/v1/auth/oidc${redirect}`, external: true }));
</script>

<template>
	<UMain class="flex flex-col items-center justify-center gap-4 p-4">
		<UPageCard class="w-full max-w-md">
			<UAlert v-if="error" class="mb-4" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
			<UAuthForm
				title="Sign In/Sign Up"
				description="Sign in/Sign up to an account to continue."
				icon="i-lucide-log-in"
				:providers="providers"
			/>
			<p v-if="!providers.length" class="text-sm text-muted">
				No sign-in provider is configured on this server.
			</p>
		</UPageCard>
	</UMain>
</template>
