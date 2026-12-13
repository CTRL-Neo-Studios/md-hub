import type * as Y from 'yjs'
import { presentableDiff } from '@codemirror/merge'

/**
 * Makes `text` read `target` in one transaction, changing only the spans where the two differ (a restore does this).
 * Everything between those spans keeps its Yjs identity, so cursors and comment anchors there stay on their words.
 */
export function replaceText(text: Y.Text, target: string) {
	const changes = presentableDiff(text.toString(), target)
	text.doc!.transact(() => {
		// From the end, so the offsets of the changes still to apply stay valid.
		for (const c of changes.toReversed()) {
			if (c.toA > c.fromA) text.delete(c.fromA, c.toA - c.fromA)
			if (c.toB > c.fromB) text.insert(c.fromA, target.slice(c.fromB, c.toB))
		}
	})
}
