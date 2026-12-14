import * as Y from 'yjs'
import { createError } from 'nuxt/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { presentableDiff } from '@codemirror/merge'
import { db, schema } from '@nuxthub/db'
import { hasNodeRole } from '../../../drive/shared/utils/drive'
import { driveError, requireNodeRole, type DriveAccess, type Caller } from '../../../drive/server/utils/access'
import { roomContent, useRooms } from '../../../drive/server/utils/rooms'
import { contentHash } from '../../../drive/server/utils/versions'
import { cleanText, marksOf, newSuggestionId, plainIds, review, spans, type Span } from '../../shared/suggestions'
import { isNote, noteText } from './notes'

const text = z.string().max(1_000_000)
export const editsSchema = z.object({
	operations: z.array(z.discriminatedUnion('op', [
		z.object({ op: z.literal('replace'), find: text.min(1), replace: text }),
		z.object({ op: z.literal('insert'), text: text.min(1), at: z.union([z.enum(['start', 'end']), z.object({ afterHeading: z.string().min(1) })]) }),
		z.object({ op: z.literal('set'), text }),
	])).min(1).max(100),
	/** `edit` changes the text; `suggest` makes suggestions. Below `editor`, always `suggest`. */
	mode: z.enum(['edit', 'suggest']).optional(),
	/** The `revision` the caller read: the request fails with 409 if the note changed since. */
	ifRevision: z.string().optional(),
})
export type Edits = z.infer<typeof editsSchema>
type Change = { from: number, to: number, insert: string }

/** A tag of the note's clean text: equal tags, equal text. */
export const revisionOf = (markdown: string) => contentHash(new TextEncoder().encode(markdown))

async function requireNote(a: Caller, nodeId: string, min: 'viewer' | 'commenter') {
	const { role } = await requireNodeRole(a, nodeId, min)
	const [node] = await db.select().from(schema.node).where(eq(schema.node.id, nodeId))
	if (!isNote(node!)) throw driveError(400, 'Not a note')
	return { node: node!, role }
}

/** The note's clean Markdown (no pending insertions) and its revision. */
export async function readNote(a: Caller, nodeId: string) {
	const { node } = await requireNote(a, nodeId, 'viewer')
	const markdown = new TextDecoder().decode(await roomContent(useRooms(), node))
	return { markdown, revision: revisionOf(markdown) }
}

const conflict = (operation: number, matches: number, what: string) =>
	createError({ statusCode: 409, statusMessage: `Operation ${operation + 1}: ${what} matched ${matches} times, not once`, data: { operation, matches } })
const occurrences = (s: string, find: string) => {
	const at: number[] = []
	for (let i = s.indexOf(find); i !== -1; i = s.indexOf(find, i + 1)) at.push(i)
	return at
}

/** Every operation as changes to `clean`, the text before the request; they must not overlap. */
function changesOf(operations: Edits['operations'], clean: string): Change[] {
	const changes = operations.flatMap((o, i): Change[] => {
		if (o.op === 'set') return presentableDiff(clean, o.text).map(c => ({ from: c.fromA, to: c.toA, insert: o.text.slice(c.fromB, c.toB) }))
		if (o.op === 'replace') {
			const at = occurrences(clean, o.find)
			if (at.length !== 1) throw conflict(i, at.length, '"find"')
			return [{ from: at[0]!, to: at[0]! + o.find.length, insert: o.replace }]
		}
		if (o.at === 'start') return [{ from: 0, to: 0, insert: o.text }]
		if (o.at === 'end') return [{ from: clean.length, to: clean.length, insert: o.text }]
		// shortcut: a `#` line inside a code block counts as a heading; parse the Markdown if that bites.
		const ends: number[] = []
		let start = 0
		for (const line of clean.split('\n')) {
			const title = /^#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(line)?.[1]
			if (title === o.at.afterHeading.trim()) ends.push(start + line.length)
			start += line.length + 1
		}
		if (ends.length !== 1) throw conflict(i, ends.length, `the heading "${o.at.afterHeading}"`)
		return [{ from: ends[0]!, to: ends[0]!, insert: `\n${o.text}` }]
	})
	// Stable: inserts at one place keep the order they were given in.
	changes.sort((x, y) => x.from - y.from)
	for (let i = 1; i < changes.length; i++)
		if (changes[i]!.from < changes[i - 1]!.to) throw driveError(400, 'Operations overlap')
	return changes
}

/**
 * Where offset `c` of the clean text is in the room's text, which also holds pending insertions: before the pending
 * insertions at that place, or after them.
 */
function cleanToDoc(runs: Span[], c: number, side: 'before' | 'after') {
	let clean = 0
	for (const r of runs) {
		if (r.sug?.kind === 'ins') {
			if (clean === c && side === 'before') return r.from
			continue
		}
		const length = r.to - r.from
		if (c < clean + length || (c === clean + length && side === 'before')) return r.from + c - clean
		clean += length
	}
	return runs.at(-1)?.to ?? 0
}

/**
 * Applies `operations` to the note in one change that people in it see live. Matching runs against the clean text as it
 * was before the request. `edit` changes the text (a `set` rejects pending suggestions first and touches only the spans
 * that differ); `suggest` strikes and inserts as suggestions by `author`, one per change. Below `editor`, always `suggest`.
 */
export async function editNote(a: DriveAccess, nodeId: string, edits: Edits, author: { by: string, name: string }) {
	const { node, role } = await requireNote(a, nodeId, 'commenter')
	const mode = hasNodeRole(role, 'editor') ? edits.mode ?? 'edit' : 'suggest'
	if (edits.operations.length > 1 && edits.operations.some(o => o.op === 'set')) throw driveError(400, '"set" must be the only operation')
	const connection = await useRooms().openDirectConnection(`${node.workspaceId}/${node.id}`, { user: a.user })
	try {
		const doc = connection.document!
		const ytext = noteText(doc)
		const clean = cleanText(ytext)
		if (edits.ifRevision && edits.ifRevision !== revisionOf(clean)) throw driveError(409, 'The note changed since it was read')
		const changes = changesOf(edits.operations, clean)
		await connection.transact(() => {
			if (mode === 'edit' && edits.operations[0]!.op === 'set') review(ytext, false)
			const runs = spans(ytext)
			const map = marksOf(doc)
			const at = Date.now()
			// From the end, so the offsets of the changes still to apply stay valid.
			for (const c of changes.toReversed()) {
				const from = cleanToDoc(runs, c.from, 'after')
				const to = c.to > c.from ? Math.max(from, cleanToDoc(runs, c.to, 'before')) : from
				if (mode === 'edit') {
					if (to > from) ytext.delete(from, to - from)
					if (c.insert) ytext.insert(from, c.insert)
					continue
				}
				const id = newSuggestionId()
				const struck = to > from ? plainIds(ytext, from, to) : []
				if (struck.length) map.set(newSuggestionId(), { id, ...author, kind: 'del', at, ranges: struck })
				if (c.insert) {
					const clock = Y.getState(doc.store, doc.clientID)
					ytext.insert(to, c.insert)
					map.set(newSuggestionId(), { id, ...author, kind: 'ins', at, ranges: [[doc.clientID, clock, c.insert.length]] })
				}
			}
		})
		return { mode, changes: changes.length, revision: revisionOf(cleanText(ytext)) }
	}
	finally {
		await connection.disconnect()
	}
}
