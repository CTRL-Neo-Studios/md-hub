<script setup lang="ts">
useHead({ title: "Home" });

definePageMeta({
	middleware: ["signin-if-session-invalid"],
});
</script>

<template>
	<UMain />
</template>

<style scoped>
@reference "~/assets/css/main.css";
</style>
