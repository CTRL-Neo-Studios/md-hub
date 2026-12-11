import { createError, getRouterParam, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { useServerAuth } from '#server/utils/core/useServerAuth'
import { loadDriveAccess, notFound } from './access'

/** The signed-in, unbanned user; 401 otherwise. */
export async function requireDriveUser(event: RequestEvent) {
	const user = await useServerAuth().getUser(event)
	if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in first' })
	if (user.banned) throw createError({ statusCode: 403, statusMessage: 'This account has been banned' })
	return user
}

/** The caller's access to the workspace named by the `[workspace]` route segment. */
export async function requireDriveAccess(event: RequestEvent) {
	return loadDriveAccess(await requireDriveUser(event), getRouterParam(event, 'workspace') ?? '')
}

/** A uuid route segment; anything else is a 404, like an unknown id. */
export function uuidParam(event: RequestEvent, name: string) {
	const parsed = z.uuid().safeParse(getRouterParam(event, name))
	if (!parsed.success) throw notFound()
	return parsed.data
}

export const nodeRoleSchema = z.enum(['viewer', 'commenter', 'editor', 'owner'])
export const workspaceRoleSchema = z.enum(['owner', 'admin', 'member', 'guest'])
/** A folder id, or null for the workspace root. */
export const parentSchema = z.uuid().nullable()
