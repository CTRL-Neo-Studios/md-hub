import { useServerHooks } from 'nuxt/server'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { CommentAuthor, ThreadView } from '../../shared/utils/drive'
import { driveError, requireNodeRole, type Caller } from './access'

// Reading needs viewer; writing needs commenter. People edit and delete their own comments; editors delete anyone's.

const authorColumns = (a: CommentAuthor) => ({ authorKind: a.kind, authorId: a.id, authorName: a.name })
const authorOf = (row: { authorKind: 'user' | 'guest', authorId: string, authorName: string }): CommentAuthor =>
	({ kind: row.authorKind, id: row.authorId, name: row.authorName })
const isAuthor = (row: { authorKind: string, authorId: string }, a: CommentAuthor) => row.authorKind === a.kind && row.authorId === a.id

/** Open rooms of the node hear about it, so their clients fetch the threads again. */
const changed = (caller: Caller, nodeId: string, threadId: string) =>
	useServerHooks().callHook('drive:comments:changed', { workspaceId: caller.workspace.id, nodeId, threadId })

/** The node's threads, oldest first, each with its comments that are not deleted. */
export async function listThreads(caller: Caller, nodeId: string): Promise<ThreadView[]> {
	await requireNodeRole(caller, nodeId, 'viewer')
	const threads = await db.select().from(schema.commentThread)
		.where(eq(schema.commentThread.nodeId, nodeId)).orderBy(asc(schema.commentThread.createdAt))
	if (!threads.length) return []
	const comments = await db.select().from(schema.comment)
		.where(and(inArray(schema.comment.threadId, threads.map(t => t.id)), isNull(schema.comment.deletedAt)))
		.orderBy(asc(schema.comment.createdAt))
	return threads.map(t => ({
		id: t.id,
		anchor: t.anchor,
		quote: t.quote,
		author: authorOf(t),
		resolvedAt: t.resolvedAt?.toISOString() ?? null,
		resolvedBy: t.resolvedBy,
		createdAt: t.createdAt.toISOString(),
		comments: comments.filter(c => c.threadId === t.id).map(c => ({
			id: c.id, author: authorOf(c), body: c.body, createdAt: c.createdAt.toISOString(), editedAt: c.editedAt?.toISOString() ?? null,
		})),
	}))
}

export async function createThread(caller: Caller, author: CommentAuthor, nodeId: string, input: { anchor: unknown, quote: string, body: string }) {
	await requireNodeRole(caller, nodeId, 'commenter')
	const thread = await db.transaction(async (tx) => {
		const [thread] = await tx.insert(schema.commentThread)
			.values({ nodeId, anchor: input.anchor, quote: input.quote, ...authorColumns(author) }).returning()
		await tx.insert(schema.comment).values({ threadId: thread!.id, body: input.body, ...authorColumns(author) })
		return thread!
	})
	await changed(caller, nodeId, thread.id)
	return { id: thread.id }
}

async function requireThread(nodeId: string, threadId: string) {
	const [thread] = await db.select().from(schema.commentThread)
		.where(and(eq(schema.commentThread.id, threadId), eq(schema.commentThread.nodeId, nodeId)))
	if (!thread) throw driveError(404, 'No such thread')
	return thread
}

export async function replyToThread(caller: Caller, author: CommentAuthor, nodeId: string, threadId: string, body: string) {
	await requireNodeRole(caller, nodeId, 'commenter')
	await requireThread(nodeId, threadId)
	const [created] = await db.insert(schema.comment).values({ threadId, body, ...authorColumns(author) }).returning({ id: schema.comment.id })
	await changed(caller, nodeId, threadId)
	return created!
}

export async function resolveThread(caller: Caller, author: CommentAuthor, nodeId: string, threadId: string, resolved: boolean) {
	await requireNodeRole(caller, nodeId, 'commenter')
	await requireThread(nodeId, threadId)
	await db.update(schema.commentThread)
		.set(resolved ? { resolvedAt: new Date(), resolvedBy: author.name } : { resolvedAt: null, resolvedBy: null })
		.where(eq(schema.commentThread.id, threadId))
	await changed(caller, nodeId, threadId)
}

/** A comment of this node that is not deleted. */
async function requireComment(nodeId: string, commentId: string) {
	const [row] = await db.select({ comment: schema.comment }).from(schema.comment)
		.innerJoin(schema.commentThread, eq(schema.commentThread.id, schema.comment.threadId))
		.where(and(eq(schema.comment.id, commentId), eq(schema.commentThread.nodeId, nodeId), isNull(schema.comment.deletedAt)))
	if (!row) throw driveError(404, 'No such comment')
	return row.comment
}

/** Only its author edits a comment. */
export async function editComment(caller: Caller, author: CommentAuthor, nodeId: string, commentId: string, body: string) {
	await requireNodeRole(caller, nodeId, 'commenter')
	const target = await requireComment(nodeId, commentId)
	if (!isAuthor(target, author)) throw driveError(403, 'Only its author can edit a comment')
	await db.update(schema.comment).set({ body, editedAt: new Date() }).where(eq(schema.comment.id, commentId))
	await changed(caller, nodeId, target.threadId)
}

/** Its author or an editor deletes a comment; a thread left with no comments goes too. */
export async function deleteComment(caller: Caller, author: CommentAuthor, nodeId: string, commentId: string) {
	const { role } = await requireNodeRole(caller, nodeId, 'commenter')
	const target = await requireComment(nodeId, commentId)
	if (!isAuthor(target, author) && role === 'commenter') throw driveError(403, 'Only its author or an editor can delete a comment')
	await db.transaction(async (tx) => {
		await tx.update(schema.comment).set({ deletedAt: new Date() }).where(eq(schema.comment.id, commentId))
		const [left] = await tx.select({ id: schema.comment.id }).from(schema.comment)
			.where(and(eq(schema.comment.threadId, target.threadId), isNull(schema.comment.deletedAt))).limit(1)
		if (!left) await tx.delete(schema.commentThread).where(eq(schema.commentThread.id, target.threadId))
	})
	await changed(caller, nodeId, target.threadId)
}
