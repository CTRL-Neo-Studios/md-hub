/// <reference types="bun" />
import { describe, expect, it } from 'bun:test'
import * as Y from 'yjs'
import { simpleDiffString } from 'lib0/diff'
import { createAnchor, resolveAnchor } from './anchors'

/** Two peers of one note, each with its own Yjs document. */
function peers(initial: string) {
	const a = new Y.Doc()
	a.getText('content').insert(0, initial)
	const b = new Y.Doc()
	Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
	const sync = () => {
		const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b))
		const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))
		Y.applyUpdate(b, fromA)
		Y.applyUpdate(a, fromB)
	}
	return { a: a.getText('content'), b: b.getText('content'), sync }
}

/** The anchored words, read through JSON as the database returns the anchor. */
const words = (text: Y.Text, anchor: unknown) => {
	const range = resolveAnchor(text, JSON.parse(JSON.stringify(anchor)))
	return range && text.toString().slice(range.from, range.to)
}

describe('comment anchors', () => {
	it('keep their words through inserts before, inside and right next to them', () => {
		const { a, b, sync } = peers('The quick brown fox jumps')
		const anchor = createAnchor(a, 10, 19)
		expect(words(b, anchor)).toBe('brown fox')

		a.insert(0, 'Oh, ')
		sync()
		expect(words(b, anchor)).toBe('brown fox')

		b.insert(b.toString().indexOf('fox'), 'red ')
		sync()
		expect(words(a, anchor)).toBe('brown red fox')

		// Typing at either edge stays outside the range.
		const at = a.toString().indexOf('brown red fox')
		a.insert(at + 'brown red fox'.length, '!')
		a.insert(at, '(')
		sync()
		expect([words(a, anchor), words(b, anchor)]).toEqual(['brown red fox', 'brown red fox'])
	})

	it('agree on both peers after concurrent edits', () => {
		const { a, b, sync } = peers('one two three four five')
		const anchor = createAnchor(a, 8, 18)
		expect(words(a, anchor)).toBe('three four')
		a.insert(0, 'zero ')
		a.insert(a.toString().indexOf('four'), 'and ')
		b.delete(0, 'one '.length)
		b.insert(b.toString().length, ' six')
		sync()
		expect(a.toString()).toBe(b.toString())
		expect([words(a, anchor), words(b, anchor)]).toEqual(['three and four', 'three and four'])
	})

	it('survive a whole-text replacement that changes only text outside them', () => {
		// How a version restore writes (phase 6): the smallest single change between the two texts.
		const { a, b, sync } = peers('# Title\n\nKeep this sentence.\n\nOld ending.')
		const anchor = createAnchor(a, 9, 27)
		expect(words(a, anchor)).toBe('Keep this sentence')
		const target = '# New title\n\nKeep this sentence.\n\nOld ending.'
		const { index, remove, insert } = simpleDiffString(a.toString(), target)
		a.doc!.transact(() => {
			a.delete(index, remove)
			a.insert(index, insert)
		})
		sync()
		expect(b.toString()).toBe(target)
		expect(words(b, anchor)).toBe('Keep this sentence')
	})

	it('collapse to nothing when their text is deleted, even by another peer', () => {
		const { a, b, sync } = peers('keep gone keep')
		const anchor = createAnchor(a, 5, 9)
		b.delete(5, 5)
		sync()
		expect([resolveAnchor(a, anchor), resolveAnchor(b, anchor)]).toEqual([null, null])
		expect(resolveAnchor(a, { start: 'nonsense', end: 1 })).toBeNull()
	})
})
