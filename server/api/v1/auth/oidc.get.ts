import { defineHandler, deleteCookie, getCookie, getQuery, sendRedirect, setCookie, useServerHooks } from "nuxt/server";
import { db, schema } from "@nuxthub/db";
import { eq } from 'drizzle-orm'

const returnCookie = "signin-return";
// A path on this site only: not `//host` or `/\host`, which browsers treat as another site.
const isLocalPath = (path: unknown): path is string => typeof path === "string" && /^\/(?![/\\])/.test(path);

// Client id, secret and discovery URL come from `runtimeConfig.oauth.oidc` (env `NUXT_OAUTH_OIDC_*`).
const oidc = defineOAuthOidcEventHandler({
	config: {
		scope: ["openid", "profile", "email"],
	},

	async onSuccess(event, { user: claims }) {
		const refuse = (reason: string) => sendRedirect(event, `/signin?error=${encodeURIComponent(reason)}`);

		if (!claims.sub) return refuse("The sign-in provider did not return a user id.");
		if (!claims.email) return refuse("The sign-in provider did not share an email address. Allow the email scope and try again.");

		let user = await db.query.user.findFirst({ where: eq(schema.user.id, claims.sub) });
		let created = false;

		if (!user) {
			const byEmail = await db.query.user.findFirst({ where: eq(schema.user.email, claims.email) });
			if (byEmail) {
				// Linking by email hands the account to whoever holds the address, so only a verified address may claim it.
				if (claims.email_verified !== true) {
					return refuse("An account with this email already exists. Verify your email address with your sign-in provider, then try again.");
				}
				[user] = await db.update(schema.user).set({ id: claims.sub, emailVerified: true }).where(eq(schema.user.id, byEmail.id)).returning();
			} else {
				[user] = await db.insert(schema.user).values({
					id: claims.sub,
					username: claims.preferred_username ?? claims.name ?? claims.email,
					email: claims.email,
					emailVerified: claims.email_verified === true,
					avatarUrl: claims.picture ?? null,
				}).returning();
				created = true;
			}
		} else if (!user.emailVerified && claims.email_verified === true && claims.email === user.email) {
			// Verified since the last sign-in: workspace invitations for this address can now be claimed.
			[user] = await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id)).returning();
		}

		if (!user) return refuse("Could not create your account.");
		if (user.banned) return refuse("This account has been banned.");

		await useServerHooks().callHook("auth:signed-in", { user, created });

		// Minimal session payload; the database stays the source of truth for role and ban status.
		await setUserSession(event, {
			user: {
				id: user.id,
				role: user.role,
				emailVerified: user.emailVerified,
			},
		});

		// Back to the page that sent the user to sign in (`?redirect=`), such as a share link.
		const back = getCookie(event, returnCookie);
		deleteCookie(event, returnCookie, { path: "/" });
		return sendRedirect(event, isLocalPath(back) ? back : "/");
	},

	onError(event, error) {
		console.error("[OIDC] error:", error);
		return sendRedirect(event, `/signin?error=${encodeURIComponent(error.message ?? "login_failed")}`);
	},
});

export default defineHandler((event) => {
	const { redirect } = getQuery(event);
	if (isLocalPath(redirect)) setCookie(event, returnCookie, redirect, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 600 });
	return oidc(event);
});
