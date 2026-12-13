/// <reference types="bun" />
/// <reference lib="dom" />
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import * as Y from 'yjs'
import { EditorState } from '@codemirror/state'
import type { EditorView as View } from '@codemirror/view'
import { yCollab } from 'y-codemirror.next'
import { checkSuggesterUpdate, cleanText, marksOf, review, spans } from './suggestions'
import { suggestCollab, suggestConfig, undoStep } from './suggest-editor'

// A DOM for this file only: bun runs every test file in one process, and the room tests need the real fetch and WebSocket.
beforeAll(() => GlobalRegistrator.register())
afterAll(() => GlobalRegistrator.unregister())
const { EditorView } = await import('@codemirror/view')

// Decorations refresh in a microtask after a local write.
const tick = () => Promise.resolve()
const BASE = 'The quick brown fox.\n\nSecond paragraph.'

function room(base: string) {
	const link = { on: true }
	type Peer = { doc: Y.Doc, text: Y.Text, view: View, undo?: Y.UndoManager, updates: Uint8Array[] }
	const peers: Peer[] = []
	function peer(user: string, opts: { suggesting?: boolean, stock?: boolean, undo?: boolean } = {}): Peer {
		const doc = new Y.Doc()
		const text = doc.getText('content')
		if (peers.length) Y.applyUpdate(doc, Y.encodeStateAsUpdate(peers[0]!.doc))
		else text.insert(0, base)
		const undo = opts.undo ? new Y.UndoManager([text, marksOf(doc)]) : undefined
		const updates: Uint8Array[] = []
		doc.on('update', (u: Uint8Array, origin: unknown) => {
			if (origin === 'relay') return
			updates.push(u)
			if (link.on) for (const q of peers) if (q.doc !== doc) Y.applyUpdate(q.doc, u, 'relay')
		})
		const ext = opts.stock
			? yCollab(text, null)
			: [suggestCollab(text, null, { undoManager: undo ?? false }), suggestConfig.of({ by: user, name: user, suggesting: !!opts.suggesting })]
		const view = new EditorView({ state: EditorState.create({ doc: text.toString(), extensions: ext }), parent: document.body })
		const p = { doc, text, view, undo, updates }
		peers.push(p)
		return p
	}
	const sync = () => {
		for (const a of peers) for (const b of peers) if (a !== b) Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)), 'relay')
	}
	return { link, peer, sync }
}

const type = (v: View, at: number, s: string) => v.dispatch({ changes: { from: at, insert: s }, selection: { anchor: at + s.length }, userEvent: 'input.type' })
const del = (v: View, from: number, to: number) => v.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'delete.backward' })
const replace = (v: View, from: number, to: number, s: string) => v.dispatch({ changes: { from, to, insert: s }, selection: { anchor: from + s.length }, userEvent: 'input.type' })
const marks = (t: Y.Text) => spans(t).map(s => `${s.sug ? `${s.sug.kind}:${s.sug.by}` : ''}[${t.toString().slice(s.from, s.to)}]`).join('')
/** Reference: every pending insertion kept, every marked deletion applied. */
const applied = (t: Y.Text) => spans(t).filter(s => s.sug?.kind !== 'del').map(s => t.toString().slice(s.from, s.to)).join('')
const as = (id: string) => ({ id, name: id })

describe('binding', () => {
	it('a stock y-codemirror.next peer shows suggested text, and its own typing stays plain', () => {
		const r = room('hello world')
		const a = r.peer('A', { stock: true })
		const b = r.peer('B', { suggesting: true })
		type(b.view, 5, ' big')
		type(a.view, 9, '!')
		expect(a.view.state.doc.toString()).toBe('hello big! world')
		expect(marks(a.text)).toBe('[hello]ins:B[ big][! world]')
	})
})

describe('suggesting mode', () => {
	it('typing is marked and extends one suggestion; own pending text really deletes', () => {
		const r = room('hello world')
		const b = r.peer('B', { suggesting: true })
		type(b.view, 5, ' bi')
		type(b.view, 8, 'g')
		expect(new Set(spans(b.text).filter(s => s.sug).map(s => s.sug!.id)).size).toBe(1)
		del(b.view, 7, 9)
		expect(b.text.toString()).toBe('hello b world')
		expect(marks(b.text)).toBe('[hello]ins:B[ b][ world]')
	})

	it('deleting accepted text keeps it, marked, and moves the cursor', () => {
		const r = room('hello world')
		const b = r.peer('B', { suggesting: true })
		del(b.view, 4, 5)
		del(b.view, 3, 4)
		expect(b.view.state.doc.toString()).toBe('hello world')
		expect(b.view.state.selection.main.head).toBe(3)
		expect(marks(b.text)).toBe('[hel]del:B[lo][ world]')
		expect(new Set([...marksOf(b.doc).values()].map(e => e.id)).size).toBe(1) // backspacing twice = one suggestion
	})

	it('replacing a selection strikes it and puts the new text after it, as one suggestion', () => {
		const r = room('hello world')
		const b = r.peer('B', { suggesting: true })
		replace(b.view, 6, 11, 'there')
		expect(b.view.state.doc.toString()).toBe('hello worldthere')
		expect(b.view.state.selection.main.head).toBe(16)
		expect(marks(b.text)).toBe('[hello ]del:B[world]ins:B[there]')
		expect(new Set([...marksOf(b.doc).values()].map(e => e.id)).size).toBe(1)
	})

	it('someone else\'s pending text is left alone', () => {
		const r = room('ab')
		const a = r.peer('A', { suggesting: true })
		const b = r.peer('B', { suggesting: true })
		type(a.view, 1, 'XY')
		del(b.view, 0, 4)
		expect(marks(b.text)).toBe('del:B[a]ins:A[XY]del:B[b]')
	})
})

describe('decorations', () => {
	it('marks are drawn on every peer, and cleared after a mark-only change', async () => {
		const r = room('hello world')
		const a = r.peer('A')
		const b = r.peer('B', { suggesting: true })
		del(b.view, 0, 5)
		await tick()
		expect(a.view.contentDOM.querySelector('.cm-sug-del')?.textContent).toBe('hello')
		review(a.text, false)
		await tick()
		expect(a.view.contentDOM.querySelector('.cm-sug-del')).toBeNull()
		expect(b.view.contentDOM.querySelector('.cm-sug-del')).toBeNull()
	})
})

describe('clean text, accept, reject', () => {
	function scenario() {
		const r = room(BASE)
		const a = r.peer('A')
		const b = r.peer('B', { suggesting: true })
		const c = r.peer('C', { suggesting: true })
		replace(b.view, 4, 9, 'slow')
		type(c.view, 0, '# ')
		const at = c.view.state.doc.toString().indexOf('Second ')
		del(c.view, at, at + 7)
		return { a, b, c }
	}

	it('clean text has no pending insertions and keeps text marked for deletion', () => {
		expect(cleanText(scenario().a.text)).toBe(BASE)
	})

	it('accept all then clean = every suggestion applied; reject all then clean = original', () => {
		const s1 = scenario(), s2 = scenario()
		const expected = applied(s1.a.text)
		expect(expected).toBe('# The slow brown fox.\n\nparagraph.')
		review(s1.a.text, true)
		expect(cleanText(s1.a.text)).toBe(expected)
		expect(s1.a.text.toString()).toBe(expected)
		expect(s1.b.view.state.doc.toString()).toBe(expected)
		review(s2.a.text, false)
		expect(cleanText(s2.a.text)).toBe(BASE)
		expect(s2.a.text.toString()).toBe(BASE)
		expect(marksOf(s2.a.doc).size).toBe(0)
	})

	it('accepting one suggestion leaves the others pending', () => {
		const { a } = scenario()
		review(a.text, true, spans(a.text).find(s => s.sug?.by === 'B')!.sug!.id)
		expect(cleanText(a.text)).toBe('The slow brown fox.\n\nSecond paragraph.')
		expect(spans(a.text).filter(s => s.sug).every(s => s.sug!.by === 'C')).toBe(true)
	})

	it('properties hold for random edits by two suggesters', () => {
		let seed = 7
		const rnd = (n: number) => {
			seed = (seed * 16807) % 2147483647
			return seed % n
		}
		for (let round = 0; round < 40; round++) {
			const docs = [0, 1].map(() => {
				const r = room(BASE)
				const a = r.peer('A')
				const suggesters = [r.peer('B', { suggesting: true }), r.peer('C', { suggesting: true })]
				return { a, suggesters }
			})
			// The same edits in two copies of the room: one is accepted, the other rejected.
			const ops = Array.from({ length: 8 }, () => [rnd(2), rnd(3), rnd(1000), rnd(1000)] as const)
			for (const { suggesters } of docs) {
				for (const [who, kind, x, y] of ops) {
					const view = suggesters[who]!.view
					const len = view.state.doc.length
					const from = x % (len + 1), to = Math.min(len, from + (y % 6))
					if (kind === 0) type(view, from, 'xy')
					else if (kind === 1 && to > from) del(view, from, to)
					else if (to > from) replace(view, from, to, 'Z')
				}
			}
			const [accepted, rejected] = docs.map(d => d.a.text)
			expect(cleanText(accepted!)).toBe(BASE)
			const expected = applied(accepted!)
			review(accepted!, true)
			expect(cleanText(accepted!)).toBe(expected)
			review(rejected!, false)
			expect(cleanText(rejected!)).toBe(BASE)
			expect(rejected!.toString()).toBe(BASE)
		}
	})
})

describe('concurrency and undo', () => {
	it('two suggesters typing at the same spot offline both keep their suggestion', () => {
		const r = room('ab')
		const a = r.peer('A', { suggesting: true })
		const b = r.peer('B', { suggesting: true })
		r.link.on = false
		type(a.view, 1, 'XX')
		type(b.view, 1, 'YY')
		r.link.on = true
		r.sync()
		expect(a.text.toString()).toBe(b.text.toString())
		expect(marks(a.text)).toMatch(/^\[a\](ins:A\[XX\]ins:B\[YY\]|ins:B\[YY\]ins:A\[XX\])\[b\]$/)
	})

	it('an editor deleting a range that contains a pending insertion: consistent on all peers', async () => {
		const r = room('one two three')
		const a = r.peer('A')
		const b = r.peer('B', { suggesting: true })
		r.link.on = false
		type(b.view, 7, ' and a half')
		del(a.view, 3, 13)
		r.link.on = true
		r.sync()
		await tick()
		expect(a.text.toString()).toBe(b.text.toString())
		expect(b.view.state.doc.toString()).toBe(b.text.toString())
		expect(marks(a.text)).toBe('[one]ins:B[ and a half]')
	})

	it('accepting while the author is still typing: only what the editor saw is accepted', () => {
		for (const ids of [[1, 2], [2, 1]]) {
			const r = room('ab')
			const a = r.peer('A')
			const b = r.peer('B', { suggesting: true })
			a.doc.clientID = ids[0]!
			b.doc.clientID = ids[1]!
			type(b.view, 1, 'XX')
			r.link.on = false
			review(a.text, true)
			type(b.view, 3, 'Z')
			r.link.on = true
			r.sync()
			expect(a.text.toString()).toBe(b.text.toString())
			expect(marks(a.text)).toBe('[aXX]ins:B[Z][b]')
		}
	})

	it('Y.UndoManager undoes an insertion and a delete mark', async () => {
		const r = room('hello world')
		const b = r.peer('B', { suggesting: true, undo: true })
		del(b.view, 0, 5)
		b.undo!.stopCapturing()
		type(b.view, 11, '!')
		b.undo!.undo()
		await tick()
		expect(marks(b.text)).toBe('del:B[hello][ world]')
		expect(b.view.state.doc.toString()).toBe('hello world')
		b.undo!.undo()
		await tick()
		expect(marks(b.text)).toBe('[hello world]')
		expect(b.view.contentDOM.querySelector('.cm-sug-del')).toBeNull()
	})
})

describe('undo while suggesting', () => {
	it('text put back by undo or redo gets a fresh entry, and the server accepts each step', async () => {
		const r = room('hello world')
		const b = r.peer('B', { suggesting: true, undo: true })
		const server = new Y.Doc()
		Y.applyUpdate(server, Y.encodeStateAsUpdate(b.doc))
		const step = (fn: () => void) => {
			const n = b.updates.length
			fn()
			b.undo!.stopCapturing()
			for (const u of b.updates.slice(n)) {
				expect(checkSuggesterUpdate(server, u, as('B'), new Set([b.doc.clientID]))).toBeNull()
				Y.applyUpdate(server, u)
			}
		}
		step(() => type(b.view, 5, ' big'))
		step(() => del(b.view, 7, 9)) // own pending text really goes
		step(() => undoStep(b.view, b.undo!, false)) // and comes back with new ids, as a suggestion of its own
		await tick()
		expect(marks(b.text)).toBe('[hello]ins:B[ b]ins:B[ig][ world]')
		step(() => undoStep(b.view, b.undo!, false))
		step(() => undoStep(b.view, b.undo!, true)) // the insertion again
		await tick()
		expect(marks(b.text)).toBe('[hello]ins:B[ big][ world]')
		expect(b.view.state.doc.toString()).toBe('hello big world')
		expect(cleanText(server.getText('content'))).toBe('hello world')
	})
})

describe('server check', () => {
	it('accepts real suggestions, step by step', () => {
		const r = room('hello world')
		const b = r.peer('B', { suggesting: true })
		const server = new Y.Doc()
		Y.applyUpdate(server, Y.encodeStateAsUpdate(b.doc))
		const steps = [() => type(b.view, 5, ' big'), () => del(b.view, 0, 5), () => del(b.view, 6, 9), () => replace(b.view, 7, 12, 'there')]
		for (const step of steps) {
			const n = b.updates.length
			step()
			for (const u of b.updates.slice(n)) {
				expect(checkSuggesterUpdate(server, u, as('B'), new Set([b.doc.clientID]))).toBeNull()
				Y.applyUpdate(server, u)
			}
		}
		expect(server.getText('content').toString()).toBe(b.text.toString())
	})

	it('a suggester typing while an editor accepts: the server still accepts the suggester\'s update', () => {
		const r = room('ab')
		const a = r.peer('A')
		const b = r.peer('B', { suggesting: true })
		type(b.view, 1, 'XX')
		const server = new Y.Doc()
		Y.applyUpdate(server, Y.encodeStateAsUpdate(a.doc))
		r.link.on = false
		const na = a.updates.length, nb = b.updates.length
		review(a.text, true)
		type(b.view, 3, 'Z')
		for (const u of a.updates.slice(na)) Y.applyUpdate(server, u)
		for (const u of b.updates.slice(nb)) expect(checkSuggesterUpdate(server, u, as('B'), new Set([b.doc.clientID]))).toBeNull()
	})

	it('refuses everything else', () => {
		const forged = (fn: (d: Y.Doc) => void) => {
			const r = room('hello world')
			const a = r.peer('A', { suggesting: true })
			type(a.view, 0, 'A:') // A's pending insertion at 0..2
			const server = new Y.Doc()
			Y.applyUpdate(server, Y.encodeStateAsUpdate(a.doc))
			const client = new Y.Doc()
			Y.applyUpdate(client, Y.encodeStateAsUpdate(a.doc))
			const sv = Y.encodeStateVector(client)
			fn(client)
			return checkSuggesterUpdate(server, Y.encodeStateAsUpdate(client, sv), as('B'), new Set([client.clientID]))
		}
		const t = (d: Y.Doc) => d.getText('content')
		const own = (d: Y.Doc, kind: 'ins' | 'del', ranges: [number, number, number][], by = 'B', extra = {}) =>
			marksOf(d).set(Math.random().toString(36), { id: 's', by, name: by, kind, at: 0, ranges, ...extra })
		const insertMarked = (d: Y.Doc, pos: number, s: string, by = 'B', extra = {}) => {
			const clock = Y.getState(d.store, d.clientID)
			t(d).insert(pos, s)
			own(d, 'ins', [[d.clientID, clock, s.length]], by, extra)
		}
		const idAt = (d: Y.Doc, pos: number) => Y.createRelativePositionFromTypeIndex(t(d), pos).item!

		expect(forged(d => insertMarked(d, 4, 'ok'))).toBeNull()
		expect(forged(d => t(d).insert(4, 'plain'))).toMatch(/insert without own ins entry/)
		expect(forged(d => insertMarked(d, 4, 'spoof', 'A'))).toMatch(/bad entry/)
		expect(forged(d => insertMarked(d, 4, 'spoof', 'B', { name: 'A' }))).toMatch(/bad entry/)
		expect(forged(d => insertMarked(d, 4, 'junk', 'B', { extra: 'x'.repeat(1000) }))).toMatch(/bad entry/)
		expect(forged(d => { insertMarked(d, 4, 'ok'); t(d).insert(4, 'x') })).toMatch(/insert without own ins entry/)
		expect(forged(d => t(d).delete(5, 3))).toMatch(/not own pending/)
		expect(forged(d => t(d).delete(0, 1))).toMatch(/not own pending/) // A's pending text
		expect(forged(d => marksOf(d).forEach((_v, k) => marksOf(d).delete(k)))).toMatch(/another person/) // accepting A's
		expect(forged(d => t(d).format(4, 3, { bold: true }))).toMatch(/non-text content/)
		expect(forged(d => d.getMap('evil').set('k', 1))).toMatch(/outside the note/)
		expect(forged(d => { const id = idAt(d, 4); own(d, 'del', [[id.client, id.clock, 3]]) })).toBeNull()
		expect(forged(d => { const id = idAt(d, 0); own(d, 'del', [[id.client, id.clock, 2]]) })).toMatch(/not visible accepted text/) // A's pending
		expect(forged(d => own(d, 'ins', [[d.clientID, 0, 3]]))).toMatch(/not written by this update/)
	})

	it('checks an update on a 200 KB note with a long history within 10 ms', () => {
		const doc = new Y.Doc()
		const t = doc.getText('content')
		const para = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(4) + '\n\n'
		while (t.length < 200_000) t.insert(t.length, para)
		let seed = 1
		const rnd = (n: number) => {
			seed = (seed * 16807) % 2147483647
			return seed % n
		}
		for (let i = 0; i < 20_000; i++) {
			const p = rnd(t.length - 10)
			if (i % 2) t.delete(p, 3)
			else t.insert(p, 'abc')
		}
		// 50 pending suggestions by others.
		for (let i = 0; i < 50; i++) {
			const clock = Y.getState(doc.store, doc.clientID)
			t.insert(i * 3000, 'sug')
			marksOf(doc).set(`k${i}`, { id: `s${i}`, by: 'A', name: 'A', kind: 'ins', at: 0, ranges: [[doc.clientID, clock, 3]] })
		}
		const client = new Y.Doc()
		Y.applyUpdate(client, Y.encodeStateAsUpdate(doc))
		const sv = Y.encodeStateVector(client)
		const clock = Y.getState(client.store, client.clientID)
		client.getText('content').insert(1000, 'x')
		marksOf(client).set('mine', { id: 'z', by: 'B', name: 'B', kind: 'ins', at: 0, ranges: [[client.clientID, clock, 1]] })
		const u = Y.encodeStateAsUpdate(client, sv)
		const runs = 100
		const t0 = performance.now()
		for (let i = 0; i < runs; i++) expect(checkSuggesterUpdate(doc, u, as('B'), new Set([client.clientID]))).toBeNull()
		expect((performance.now() - t0) / runs).toBeLessThan(10)
	}, 60_000)
})
