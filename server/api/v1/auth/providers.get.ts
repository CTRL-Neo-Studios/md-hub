import { defineHandler, useRuntimeConfig } from "nuxt/server";

/** The sign-in providers this server is configured for, in the order the sign-in page shows them. */
export default defineHandler(() => {
	const { oauth } = useRuntimeConfig();
	return [
		...(oauth.github.clientId ? ["github" as const] : []),
		...(oauth.oidc.clientId && oauth.oidc.openidConfig ? ["oidc" as const] : []),
	];
});
