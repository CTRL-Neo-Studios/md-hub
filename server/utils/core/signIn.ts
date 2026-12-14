import { deleteCookie, getCookie, getQuery, sendRedirect, setCookie, useServerHooks, type RequestEvent } from "nuxt/server";
import { db, schema } from "@nuxthub/db";
import { eq } from "drizzle-orm";

const returnCookie = "signin-return";
// A path on this site only: not `//host` or `/\host`, which browsers treat as another site.
const isLocalPath = (path: unknown): path is string => typeof path === "string" && /^\/(?![/\\])/.test(path);

/** What a sign-in provider says about the person. `id` is unique across providers (e.g. `github:<id>`). */
export type SignInIdentity = { id: string; email?: string | null; emailVerified: boolean; username?: string; avatarUrl?: string | null };

/** On the first request of a sign-in: keep `?redirect=` (a page on this site) to come back to afterwards. */
export function rememberReturn(event: RequestEvent) {
	const { redirect } = getQuery(event);
	if (isLocalPath(redirect)) setCookie(event, returnCookie, redirect, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 600 });
}

export const refuseSignIn = (event: RequestEvent, reason: string) => sendRedirect(event, `/signin?error=${encodeURIComponent(reason)}`);

/**
 * Finds or creates the account for a provider's identity, starts the session and goes back to where sign-in began.
 * An existing account with the same email is taken over only when the provider verified the address.
 */
export async function completeSignIn(event: RequestEvent, identity: SignInIdentity) {
	if (!identity.email) return refuseSignIn(event, "The sign-in provider did not share an email address. Allow the email scope and try again.");

	let user = await db.query.user.findFirst({ where: eq(schema.user.id, identity.id) });
	let created = false;

	if (!user) {
		const byEmail = await db.query.user.findFirst({ where: eq(schema.user.email, identity.email) });
		if (byEmail) {
			// Linking by email hands the account to whoever holds the address, so only a verified address may claim it.
			if (!identity.emailVerified) {
				return refuseSignIn(event, "An account with this email already exists. Verify your email address with your sign-in provider, then try again.");
			}
			[user] = await db.update(schema.user).set({ id: identity.id, emailVerified: true }).where(eq(schema.user.id, byEmail.id)).returning();
		} else {
			[user] = await db.insert(schema.user).values({
				id: identity.id,
				username: identity.username ?? identity.email,
				email: identity.email,
				emailVerified: identity.emailVerified,
				avatarUrl: identity.avatarUrl ?? null,
			}).returning();
			created = true;
		}
	} else if (!user.emailVerified && identity.emailVerified && identity.email === user.email) {
		// Verified since the last sign-in: workspace invitations for this address can now be claimed.
		[user] = await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id)).returning();
	}

	if (!user) return refuseSignIn(event, "Could not create your account.");
	if (user.banned) return refuseSignIn(event, "This account has been banned.");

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
}
