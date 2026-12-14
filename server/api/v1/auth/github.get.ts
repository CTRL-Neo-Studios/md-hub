import { defineHandler } from "nuxt/server";
import { $fetch } from "ofetch";
import { completeSignIn, refuseSignIn, rememberReturn } from "#server/utils/core/signIn";

type GitHubEmail = { email: string; primary: boolean; verified: boolean };

// Client id and secret come from `runtimeConfig.oauth.github` (env `NUXT_OAUTH_GITHUB_*`).
const github = defineOAuthGitHubEventHandler({
	config: {
		scope: ["user:email"],
	},

	async onSuccess(event, { user, tokens }) {
		// The profile's email may be hidden or unverified: use the primary address and whether GitHub verified it.
		const emails = await $fetch<GitHubEmail[]>("https://api.github.com/user/emails", {
			headers: { "User-Agent": "md-hub", "Authorization": `token ${tokens.access_token}` },
		});
		const primary = emails.find(e => e.primary);
		return completeSignIn(event, {
			id: `github:${user.id}`,
			email: primary?.email,
			emailVerified: primary?.verified === true,
			username: user.login,
			avatarUrl: user.avatar_url,
		});
	},

	onError(event, error) {
		console.error("[GitHub] error:", error);
		return refuseSignIn(event, error.message ?? "login_failed");
	},
});

export default defineHandler((event) => {
	rememberReturn(event);
	return github(event);
});
