// The editor side of suggestions: a fork of y-codemirror.next's sync plugin that writes suggestion entries,
// a transaction filter that turns edits into suggestions while suggesting, and the marks drawn on the text.
import * as Y from 'yjs'
import { Annotation, EditorState, Facet, Prec, StateEffect, StateField, Transaction, type Extension } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { YSyncConfig, yRemoteSelections, yRemoteSelectionsTheme, ySyncAnnotation, ySyncFacet } from 'y-codemirror.next'
import { colorOf } from '../../drive/shared/utils/drive'
import { listSuggestions, marksOf, newSuggestionId, plainIds, spans, type Entry, type IdRange, type Sug, type Suggestion } from './suggestions'

/** Who writes (`by` is the subject id the server checks), and whether edits become suggestions. */
export type SuggestConfig = { by: string, name: string, suggesting: boolean }
export const suggestConfig = Facet.define<SuggestConfig, SuggestConfig>({
	combine: v => v[v.length - 1] ?? { by: '', name: '', suggesting: false },
})
const markDeletes = Annotation.define<{ from: number, to: number }[]>()
const refresh = StateEffect.define<null>()

const suggestFilter = EditorState.transactionFilter.of((tr) => {
	const cfg = tr.startState.facet(suggestConfig)
	if (!cfg.suggesting || !tr.docChanged || tr.annotation(ySyncAnnotation)) return tr
	const runs = spans(tr.startState.facet(ySyncFacet).ytext)
	const changes: { from: number, to?: number, insert?: string }[] = []
	const marks: { from: number, to: number }[] = []
	let cursor = null as { pos: number, assoc: -1 | 1 } | null
	tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
		let insertAt = fromA
		for (const r of runs) {
			const from = Math.max(r.from, fromA), to = Math.min(r.to, toA)
			if (from >= to) continue
			if (r.sug?.kind === 'ins' && r.sug.by === cfg.by) changes.push({ from, to })
			else if (!r.sug) marks.push({ from, to })
			insertAt = to
		}
		if (inserted.length) {
			changes.push({ from: insertAt, insert: inserted.toString() })
			cursor = { pos: insertAt, assoc: 1 }
		}
		else if (toA > fromA) cursor = { pos: tr.isUserEvent('delete.forward') ? toA : fromA, assoc: -1 }
	})
	const changeSet = tr.startState.changes(changes)
	const head = cursor ? changeSet.mapPos(cursor.pos, cursor.assoc) : changeSet.mapPos(tr.startState.selection.main.head)
	return { changes, selection: { anchor: head }, annotations: [markDeletes.of(marks)], userEvent: tr.annotation(Transaction.userEvent), scrollIntoView: true }
})

class SuggestSync {
	conf: YSyncConfig
	ytext: Y.Text
	map: Y.Map<Entry>
	observer: (e: Y.YTextEvent, tr: Y.Transaction) => void
	mapObserver: (e: Y.YMapEvent<Entry>, tr: Y.Transaction) => void
	constructor(public view: EditorView) {
		this.conf = view.state.facet(ySyncFacet)
		this.ytext = this.conf.ytext
		this.map = marksOf(this.ytext.doc!)
		this.observer = (event, tr) => {
			if (tr.origin === this.conf) return
			const changes: { from: number, to: number, insert: string }[] = []
			let pos = 0
			for (const d of event.delta) {
				if (d.insert != null) changes.push({ from: pos, to: pos, insert: d.insert as string })
				else if (d.delete != null) {
					changes.push({ from: pos, to: pos + d.delete, insert: '' })
					pos += d.delete
				}
				else pos += d.retain!
			}
			view.dispatch({ changes, annotations: [ySyncAnnotation.of(this.conf)], effects: refresh.of(null) })
		}
		// Mark-only changes (a remote delete mark, a review) change no text but need a redraw.
		this.mapObserver = (_e, tr) => {
			if (tr.origin !== this.conf && !(tr.changed as Map<unknown, unknown>).has(this.ytext)) view.dispatch({ effects: refresh.of(null) })
		}
		this.ytext.observe(this.observer)
		this.map.observe(this.mapObserver)
	}

	update(update: ViewUpdate) {
		const local = update.transactions.filter(tr => tr.annotation(ySyncAnnotation) !== this.conf && (tr.docChanged || tr.annotation(markDeletes)?.length))
		if (!local.length) return
		const cfg = update.startState.facet(suggestConfig)
		const doc = this.ytext.doc!
		doc.transact(() => {
			for (const tr of local) {
				for (const m of tr.annotation(markDeletes) ?? []) {
					const ranges = plainIds(this.ytext, m.from, m.to)
					if (ranges.length) this.map.set(newSuggestionId(), { ...this.sugFor(m.from, m.to, cfg, 'del'), ranges })
				}
				let adj = 0
				tr.changes.iterChanges((fromA, toA, _fromB, _toB, insert) => {
					const text = insert.sliceString(0, insert.length, '\n')
					if (toA > fromA) this.ytext.delete(fromA + adj, toA - fromA)
					if (text) {
						const sug = cfg.suggesting ? this.sugFor(fromA + adj, fromA + adj, cfg, 'ins') : null
						const clock = Y.getState(doc.store, doc.clientID)
						this.ytext.insert(fromA + adj, text)
						if (sug) this.map.set(newSuggestionId(), { ...sug, ranges: [[doc.clientID, clock, text.length]] })
					}
					adj += text.length - (toA - fromA)
				})
			}
		}, this.conf)
		queueMicrotask(() => this.view.dispatch({ effects: refresh.of(null) }))
	}

	/** Writing next to your own suggestion keeps its id, so a typed word or a replacement is one suggestion. */
	sugFor(from: number, to: number, cfg: SuggestConfig, kind: Sug['kind']): Sug {
		const runs = spans(this.ytext)
		const left = runs.find(r => r.from < from && from <= r.to)?.sug
		const right = runs.find(r => r.from <= to && to < r.to)?.sug
		const own = [left, kind === 'del' ? right : undefined].find(s => s?.by === cfg.by && (kind === 'ins' || s.kind === 'del'))
		return { id: own?.id ?? newSuggestionId(), by: cfg.by, name: cfg.name, kind, at: own?.at ?? Date.now() }
	}

	destroy() {
		this.ytext.unobserve(this.observer)
		this.map.unobserve(this.mapObserver)
	}
}

const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function build(state: EditorState) {
	const ytext = state.facet(ySyncFacet).ytext
	const runs = spans(ytext)
	return {
		list: listSuggestions(ytext, runs),
		deco: Decoration.set(runs.filter(s => s.sug && s.to > s.from).map(({ from, to, sug }) => Decoration.mark({
			class: `cm-sug-${sug!.kind}`,
			attributes: { 'data-sug': sug!.id, 'title': `${sug!.kind === 'ins' ? 'Insertion' : 'Deletion'} suggested by ${sug!.name}, ${when(sug!.at)}`, 'style': `--sug: ${colorOf(sug!.by)}` },
		}).range(from, to))),
	}
}

/**
 * The pending suggestions (for the panel) and their marks, in the author's colour with author and time on hover.
 * shortcut: full rebuild per change (3 ms on 200 KB); make it incremental if large notes lag.
 */
export const suggestionsField = StateField.define<{ list: Suggestion[], deco: DecorationSet }>({
	create: build,
	update(value, tr) {
		if (tr.effects.some(e => e.is(refresh))) return build(tr.state)
		return tr.docChanged ? { list: value.list, deco: value.deco.map(tr.changes) } : value
	},
	provide: f => EditorView.decorations.from(f, v => v.deco),
})

const theme = EditorView.baseTheme({
	'.cm-sug-ins': { color: 'var(--sug)', textDecoration: 'underline', backgroundColor: 'color-mix(in srgb, var(--sug) 12%, transparent)' },
	'.cm-sug-del': { color: 'var(--sug)', textDecoration: 'line-through', opacity: '0.75' },
})

/**
 * Undoes or redoes one step. Text a step puts back has new Yjs ids, so while suggesting it gets a fresh `ins` entry
 * in the same transaction (the server refuses text without one).
 */
export function undoStep(view: EditorView, undoManager: Y.UndoManager, redo: boolean) {
	if (!(redo ? undoManager.canRedo() : undoManager.canUndo())) return false
	const ytext = view.state.facet(ySyncFacet).ytext
	const doc = ytext.doc!
	const cfg = view.state.facet(suggestConfig)
	doc.transact(() => {
		const clock = Y.getState(doc.store, doc.clientID)
		if (redo) undoManager.redo()
		else undoManager.undo()
		const ranges: IdRange[] = []
		for (let item = (ytext as unknown as { _start: Y.Item | null })._start; item; item = item.right)
			if (!item.deleted && item.countable && item.id.client === doc.clientID && item.id.clock >= clock) ranges.push([item.id.client, item.id.clock, item.length])
		if (cfg.suggesting && ranges.length) marksOf(doc).set(newSuggestionId(), { id: newSuggestionId(), by: cfg.by, name: cfg.name, kind: 'ins', at: Date.now(), ranges })
		// `undo()` has already cleared its flag; the undo manager files this transaction when it ends, by these flags.
		if (redo) undoManager.redoing = true
		else undoManager.undoing = true
	}, undoManager)
	undoManager.undoing = undoManager.redoing = false
	return true
}

/**
 * `yCollab` with suggestions: give `suggestConfig` alongside. With an undo manager (tracking `content` and `suggestions`:
 * a delete mark changes no text), undo and redo go through `undoStep`. y-codemirror.next's undo plugin is left out:
 * it restores the selection from inside the undo's transaction, before the text has reached the editor.
 */
export function suggestCollab(ytext: Y.Text, awareness: unknown, opts: { undoManager?: Y.UndoManager | false } = {}): Extension {
	const conf = new YSyncConfig(ytext, awareness as never)
	const undoManager = opts.undoManager
	// Local edits are written with `conf` as their origin (`SuggestSync`): those are what undo tracks.
	if (undoManager) undoManager.addTrackedOrigin(conf)
	return [
		ySyncFacet.of(conf),
		awareness ? [yRemoteSelectionsTheme, yRemoteSelections] : [],
		ViewPlugin.fromClass(SuggestSync),
		suggestFilter,
		suggestionsField,
		theme,
		undoManager
			? [
					Prec.highest(keymap.of([
						{ key: 'Mod-z', run: view => undoStep(view, undoManager, false), preventDefault: true },
						{ key: 'Mod-y', mac: 'Mod-Shift-z', run: view => undoStep(view, undoManager, true), preventDefault: true },
						{ key: 'Mod-Shift-z', run: view => undoStep(view, undoManager, true), preventDefault: true },
					])),
					EditorView.domEventHandlers({
						beforeinput(event, view) {
							if (event.inputType === 'historyUndo') return undoStep(view, undoManager, false)
							if (event.inputType === 'historyRedo') return undoStep(view, undoManager, true)
							return false
						},
					}),
				]
			: [],
	]
}
