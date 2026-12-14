import { createError, getRouterParam, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { useServerAuth } from '#server/utils/core/useServerAuth'
import type { Author } from '../../shared/utils/drive'
import { driveError, loadDriveAccess, notFound, resolveLink, type Caller, type DriveAccess } from './access'
import { resolveToken } from './tokens'

/** The signed-in, unbanned user; 401 otherwise. */
export async function requireDriveUser(event: RequestEvent) {
	const user = await useServerAuth().getUser(event)
	if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in first' })
	if (user.banned) throw createError({ statusCode: 403, statusMessage: 'This account has been banned' })
	return user
}

/** The signed-in member's access to the workspace named by the `[workspace]` route segment; API tokens are not taken. */
export async function requireSessionAccess(event: RequestEvent) {
	return loadDriveAccess(await requireDriveUser(event), getRouterParam(event, 'workspace') ?? '')
}

/**
 * The caller's access to the workspace named by the `[workspace]` route segment: the signed-in member, or the member an
 * API token (`Authorization: Bearer …`) acts for. A token of another workspace gets 404, like a workspace one is not in.
 */
export async function requireDriveAccess(event: RequestEvent): Promise<DriveAccess> {
	const bearer = /^Bearer (\S+)$/.exec(event.req.headers.get('authorization') ?? '')?.[1]
	if (!bearer) return requireSessionAccess(event)
	const access = await resolveToken(bearer)
	if (!access) throw driveError(401, 'Invalid, revoked or expired token')
	if (access.workspace.slug !== getRouterParam(event, 'workspace')) throw notFound()
	return access
}

/** The caller the share link in the `[token]` route segment makes, signed in or not. */
export async function requireLinkAccess(event: RequestEvent) {
	const user = await useServerAuth().getUser(event)
	if (user?.banned) throw createError({ statusCode: 403, statusMessage: 'This account has been banned' })
	// Unknown, revoked, expired and switched-off links all answer the same.
	const caller = await resolveLink(getRouterParam(event, 'token') ?? '', user)
	if (!caller) throw driveError(404, 'This link does not work')
	return caller
}

/** Routes that exist both for members (`/workspaces/[workspace]/…`) and through a share link (`/links/[token]/…`). */
export const requireCaller = (event: RequestEvent): Promise<Caller> =>
	getRouterParam(event, 'token') ? requireLinkAccess(event) : requireDriveAccess(event)

/** Who writes as the caller: their account, or the name a visitor without one chose (`POST /api/v1/guest`). */
export async function requireAuthor(event: RequestEvent, caller: Caller): Promise<Author> {
	if (caller.user) return { kind: 'user', id: caller.user.id, name: caller.token ? `${caller.user.username} (${caller.token.name})` : caller.user.username }
	const guest = (await useServerAuth().getUserSession(event)).guest
	if (!guest) throw driveError(400, 'Choose a name first')
	return { kind: 'guest', id: guest.id, name: guest.name }
}

/** A uuid route segment; anything else is a 404, like an unknown id. */
export function uuidParam(event: RequestEvent, name: string) {
	const parsed = z.uuid().safeParse(getRouterParam(event, name))
	if (!parsed.success) throw notFound()
	return parsed.data
}

export const nodeRoleSchema = z.enum(['viewer', 'commenter', 'editor', 'owner'])
export const workspaceRoleSchema = z.enum(['owner', 'admin', 'member', 'guest'])
export const commentBodySchema = z.string().trim().min(1).max(10_000)
/** A folder id, or null for the workspace root. */
export const parentSchema = z.uuid().nullable()
