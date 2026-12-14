import { defineHandler } from "nuxt/server";
import { completeSignIn, refuseSignIn, rememberReturn } from "#server/utils/core/signIn";

// Client id, secret and discovery URL come from `runtimeConfig.oauth.oidc` (env `NUXT_OAUTH_OIDC_*`).
const oidc = defineOAuthOidcEventHandler({
	config: {
		scope: ["openid", "profile", "email"],
	},

	async onSuccess(event, { user: claims }) {
		if (!claims.sub) return refuseSignIn(event, "The sign-in provider did not return a user id.");
		return completeSignIn(event, {
			id: claims.sub,
			email: claims.email,
			emailVerified: claims.email_verified === true,
			username: claims.preferred_username ?? claims.name,
			avatarUrl: claims.picture,
		});
	},

	onError(event, error) {
		console.error("[OIDC] error:", error);
		return refuseSignIn(event, error.message ?? "login_failed");
	},
});

export default defineHandler((event) => {
	rememberReturn(event);
	return oidc(event);
});
