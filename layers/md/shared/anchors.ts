import * as Y from 'yjs'

/**
 * Where a comment sits in a note: two Yjs relative positions as JSON. They name characters, not offsets, so the range
 * follows its words through any edit, local or remote. Text typed just before or just after the range stays outside it.
 */
export type TextAnchor = { start: unknown, end: unknown }

export function createAnchor(text: Y.Text, from: number, to: number): TextAnchor {
	return {
		start: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, from, 0)),
		end: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, to, -1)),
	}
}

const isAnchor = (value: unknown): value is TextAnchor => typeof value === 'object' && value !== null && 'start' in value && 'end' in value

/** The anchor's range in `text` now; null once all of its text is deleted (or it is not an anchor into `text`). */
export function resolveAnchor(text: Y.Text, anchor: unknown): { from: number, to: number } | null {
	if (!isAnchor(anchor) || !text.doc) return null
	try {
		const start = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(anchor.start), text.doc)
		const end = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(anchor.end), text.doc)
		if (!start || !end || start.type !== text || end.type !== text || start.index >= end.index) return null
		return { from: start.index, to: end.index }
	} catch {
		// Stored JSON that is not a relative position.
		return null
	}
}
