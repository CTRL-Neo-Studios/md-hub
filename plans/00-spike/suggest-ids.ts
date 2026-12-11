// Phase 0 spike, candidate A': suggestion marks as Yjs item-ID ranges in a side map, on Yjs 13. Throwaway code.
//
// The text (`content`) holds accepted text plus pending insertions, written with no attributes.
// The map (`suggestions`) holds one immutable entry per write, keyed by a fresh nonce:
//   { id, by, kind: 'ins' | 'del', at, ranges: [client, clock, len][] }
// A character is pending when its own Yjs ID is in an entry. Membership follows the item, not its position,
// so concurrent edits cannot move a mark onto other text (attributes can: see suggest.ts and its tests).
import * as Y from 'yjs'
import { Annotation, Facet, StateEffect, StateField, EditorState, Transaction, type Extension } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { yCollab, ySync, ySyncAnnotation, ySyncFacet, type YSyncConfig } from 'y-codemirror.next'

export type IdRange = [client: number, clock: number, len: number]
export type Entry = { id: string, by: string, kind: 'ins' | 'del', at: number, ranges: IdRange[] }
export type Sug = Omit<Entry, 'ranges'>
type Span = { from: number, to: number, sug: Sug | null }

export const marksOf = (doc: Y.Doc) => doc.getMap<Entry>('suggestions')
const newId = () => Math.random().toString(36).slice(2, 10)

// --- reading the text -------------------------------------------------------------------------------

/** Visible text as runs with their mark. Walks Yjs items; `_start` is internal but stable in Yjs 13. */
export function spans(ytext: Y.Text): Span[] {
    const byClient = new Map<number, { from: number, to: number, sug: Sug }[]>()
    for (const e of marksOf(ytext.doc!).values()) {
        const { ranges, ...sug } = e
        for (const [client, clock, len] of ranges) {
            let list = byClient.get(client)
            if (!list) byClient.set(client, list = [])
            list.push({ from: clock, to: clock + len, sug })
        }
    }
    const out: Span[] = []
    let pos = 0
    const push = (len: number, sug: Sug | null) => {
        const last = out[out.length - 1]
        if (last && (last.sug === sug || (last.sug && sug && last.sug.id === sug.id && last.sug.kind === sug.kind && last.sug.by === sug.by))) last.to += len
        else out.push({ from: pos, to: pos + len, sug })
        pos += len
    }
    for (let item = (ytext as unknown as { _start: Y.Item | null })._start; item; item = item.right) {
        if (item.deleted || !item.countable) continue
        const { client, clock } = item.id
        const hits = (byClient.get(client) ?? []).filter(r => r.from < clock + item!.length && clock < r.to).sort((a, b) => a.from - b.from)
        let c = clock
        for (const h of hits) {
            if (h.from > c) push(h.from - c, null)
            const end = Math.min(h.to, clock + item.length)
            if (end > Math.max(c, h.from)) push(end - Math.max(c, h.from), h.sug)
            c = Math.max(c, end)
        }
        if (clock + item.length > c) push(clock + item.length - c, null)
    }
    return out
}

/** Everything that leaves a note: pending insertions dropped, text marked for deletion kept. */
export function cleanText(ytext: Y.Text): string {
    const s = ytext.toString()
    return spans(ytext).filter(r => r.sug?.kind !== 'ins').map(r => s.slice(r.from, r.to)).join('')
}

/** IDs of the visible characters in [from, to) that carry no mark. */
function plainIds(ytext: Y.Text, from: number, to: number): IdRange[] {
    const out: IdRange[] = []
    const pending = spans(ytext).filter(s => s.sug)
    let pos = 0
    for (let item = (ytext as unknown as { _start: Y.Item | null })._start; item && pos < to; item = item.right) {
        if (item.deleted || !item.countable) continue
        for (let i = 0; i < item.length; i++, pos++) {
            if (pos < from || pos >= to || pending.some(s => s.from <= pos && pos < s.to)) continue
            const last = out[out.length - 1], clock = item.id.clock + i
            if (last && last[0] === item.id.client && last[1] + last[2] === clock) last[2]++
            else out.push([item.id.client, clock, 1])
        }
    }
    return out
}

// --- review -----------------------------------------------------------------------------------------

/** Accept (true) or reject (false) one suggestion, or all. Entries written concurrently with new nonces survive. */
export function review(ytext: Y.Text, accept: boolean, id?: string, origin?: unknown) {
    const map = marksOf(ytext.doc!)
    ytext.doc!.transact(() => {
        for (const s of spans(ytext).reverse()) {
            if (!s.sug || (id && s.sug.id !== id)) continue
            if ((s.sug.kind === 'ins') !== accept) ytext.delete(s.from, s.to - s.from)
        }
        for (const [key, e] of [...map.entries()]) if (!id || e.id === id) map.delete(key)
    }, origin)
}

// --- the editor side --------------------------------------------------------------------------------

export const suggestConfig = Facet.define<{ user: string, suggesting: boolean }, { user: string, suggesting: boolean }>({
    combine: v => v[v.length - 1] ?? { user: 'anon', suggesting: false },
})
const markDeletes = Annotation.define<{ from: number, to: number }[]>()
const refresh = StateEffect.define<null>()

const suggestFilter = EditorState.transactionFilter.of((tr) => {
    const cfg = tr.startState.facet(suggestConfig)
    if (!cfg.suggesting || !tr.docChanged || tr.annotation(ySyncAnnotation)) return tr
    const runs = spans(tr.startState.facet(ySyncFacet).ytext)
    const changes: { from: number, to?: number, insert?: string }[] = []
    const marks: { from: number, to: number }[] = []
    let cursor: { pos: number, assoc: -1 | 1 } | null = null
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        let insertAt = fromA
        for (const r of runs) {
            const from = Math.max(r.from, fromA), to = Math.min(r.to, toA)
            if (from >= to) continue
            if (r.sug?.kind === 'ins' && r.sug.by === cfg.user) changes.push({ from, to })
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
                else if (d.delete != null) { changes.push({ from: pos, to: pos + d.delete, insert: '' }); pos += d.delete }
                else pos += d.retain!
            }
            view.dispatch({ changes, annotations: [ySyncAnnotation.of(this.conf)], effects: refresh.of(null) })
        }
        // Mark-only changes (a remote delete mark, a review) change no text but need a redraw.
        this.mapObserver = (_e, tr) => {
            if (tr.origin !== this.conf && !tr.changed.has(this.ytext)) view.dispatch({ effects: refresh.of(null) })
        }
        this.ytext.observe(this.observer)
        this.map.observe(this.mapObserver)
    }

    update(update: ViewUpdate) {
        const local = update.transactions.filter(tr => tr.annotation(ySyncAnnotation) !== this.conf && (tr.docChanged || tr.annotation(markDeletes)?.length))
        if (!local.length) return
        const { user, suggesting } = update.startState.facet(suggestConfig)
        const doc = this.ytext.doc!
        doc.transact(() => {
            for (const tr of local) {
                for (const m of tr.annotation(markDeletes) ?? []) {
                    const ranges = plainIds(this.ytext, m.from, m.to)
                    if (ranges.length) this.map.set(newId(), { ...this.sugFor(m.from, m.to, user, 'del'), ranges })
                }
                let adj = 0
                tr.changes.iterChanges((fromA, toA, _fromB, _toB, insert) => {
                    const text = insert.sliceString(0, insert.length, '\n')
                    if (toA > fromA) this.ytext.delete(fromA + adj, toA - fromA)
                    if (text) {
                        const sug = suggesting ? this.sugFor(fromA + adj, fromA + adj, user, 'ins') : null
                        const clock = Y.getState(doc.store, doc.clientID)
                        this.ytext.insert(fromA + adj, text)
                        if (sug) this.map.set(newId(), { ...sug, ranges: [[doc.clientID, clock, text.length]] })
                    }
                    adj += text.length - (toA - fromA)
                })
            }
        }, this.conf)
        queueMicrotask(() => this.view.dispatch({ effects: refresh.of(null) }))
    }

    /** Writing next to your own suggestion keeps its id, so a typed word or a replacement is one suggestion. */
    sugFor(from: number, to: number, user: string, kind: Sug['kind']): Sug {
        const runs = spans(this.ytext)
        const left = runs.find(r => r.from < from && from <= r.to)?.sug
        const right = runs.find(r => r.from <= to && to < r.to)?.sug
        const own = [left, kind === 'del' ? right : undefined].find(s => s?.by === user && (kind === 'ins' || s.kind === 'del'))
        return { id: own?.id ?? newId(), by: user, kind, at: own?.at ?? Date.now() }
    }

    destroy() {
        this.ytext.unobserve(this.observer)
        this.map.unobserve(this.mapObserver)
    }
}

const suggestDecorations = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
        if (!tr.effects.some(e => e.is(refresh))) return deco.map(tr.changes)
        return Decoration.set(spans(tr.state.facet(ySyncFacet).ytext).filter(s => s.sug && s.to > s.from).map(s =>
            Decoration.mark({ class: `cm-sug-${s.sug!.kind}`, attributes: { 'data-sug': s.sug!.id, 'data-by': s.sug!.by } }).range(s.from, s.to)))
    },
    provide: f => EditorView.decorations.from(f),
})

const theme = EditorView.baseTheme({
    '.cm-sug-ins': { color: 'var(--ui-success, #16a34a)', textDecoration: 'underline' },
    '.cm-sug-del': { color: 'var(--ui-error, #dc2626)', textDecoration: 'line-through' },
})

export function suggestCollab(ytext: Y.Text, awareness: unknown, opts: { user: string, suggesting: boolean, undoManager?: Y.UndoManager | false }): Extension {
    return [
        ...(yCollab(ytext, awareness as never, { undoManager: opts.undoManager ?? false }) as Extension[]).filter(e => e !== ySync),
        ViewPlugin.fromClass(SuggestSync),
        suggestConfig.of({ user: opts.user, suggesting: opts.suggesting }),
        suggestFilter,
        suggestDecorations,
        theme,
    ]
}

// --- server side ------------------------------------------------------------------------------------

const inRanges = (ranges: IdRange[], client: number, clock: number) => ranges.some(([c, k, l]) => c === client && k <= clock && clock < k + l)

/**
 * Would `update` from `sender` (a suggester whose connection owns the Yjs `clientIds`) be allowed on `doc`?
 * Reads the decoded update against the live document; no copy. Allowed:
 * - new text, written by the sender's clients, every character covered by a new `ins` entry of the sender;
 * - new `del` entries of the sender over visible, unmarked text;
 * - deleting the sender's own pending text, and removing the sender's own entries.
 */
export function checkSuggesterUpdate(doc: Y.Doc, update: Uint8Array, sender: string, clientIds: Set<number>): string | null {
    const { structs, ds } = Y.decodeUpdate(update)
    const text = doc.getText('content'), map = marksOf(doc)
    const store = doc.store
    const known = (id: Y.ID) => id.clock < Y.getState(store, id.client)
    const parentOf = (item: Y.Item): unknown => {
        if (typeof item.parent === 'string') return doc.share.get(item.parent)
        if (item.parent) return undefined // nested type: never allowed
        const ref = item.origin ?? item.rightOrigin
        if (!ref) return undefined
        if (known(ref)) return (Y.getItem(store, ref) as Y.Item).parent
        const sibling = structs.find(s => s.id.client === ref.client && s.id.clock <= ref.clock && ref.clock < s.id.clock + s.length)
        return sibling instanceof Y.Item ? parentOf(sibling) : undefined
    }
    const pending = [...map.values()]
    const ownPending = pending.filter(e => e.by === sender && e.kind === 'ins').flatMap(e => e.ranges)
    const anyPending = pending.flatMap(e => e.ranges)

    const newText: Y.Item[] = []
    const newEntries: Entry[] = []
    for (const s of structs) {
        if (s instanceof Y.Skip) continue
        if (!clientIds.has(s.id.client)) return 'struct from a client the sender does not own'
        if (!(s instanceof Y.Item)) return 'unexpected struct'
        const parent = parentOf(s)
        if (parent === text) {
            if (!(s.content instanceof Y.ContentString)) return 'non-text content in the note'
            newText.push(s)
        }
        else if (parent === map && s.parentSub && s.content instanceof Y.ContentAny) {
            if (map.has(s.parentSub)) return 'overwrites an entry'
            const e = s.content.getContent()[0] as Entry
            if (!e || e.by !== sender || (e.kind !== 'ins' && e.kind !== 'del') || !Array.isArray(e.ranges)) return 'bad entry'
            newEntries.push(e)
        }
        else return 'writes outside the note and its suggestions'
    }
    const newIns = newEntries.filter(e => e.kind === 'ins').flatMap(e => e.ranges)
    for (const item of newText)
        for (let i = 0; i < item.length; i++)
            if (!inRanges(newIns, item.id.client, item.id.clock + i)) return 'insert without own ins entry'
    for (const e of newEntries) {
        if (e.kind === 'ins') {
            for (const [c, k, l] of e.ranges)
                for (let i = 0; i < l; i++) if (!newText.some(t => t.id.client === c && t.id.clock <= k + i && k + i < t.id.clock + t.length)) return 'ins entry over text not written by this update'
        } else {
            for (const [c, k, l] of e.ranges)
                for (let i = 0; i < l; i++) {
                    const id = Y.createID(c, k + i)
                    if (!known(id)) return 'del entry over unknown text'
                    const item = Y.getItem(store, id) as Y.Item
                    if (item.deleted || item.parent !== text || inRanges(anyPending, c, k + i)) return 'del entry over text that is not visible accepted text'
                }
        }
    }
    let error: string | null = null
    ds.clients.forEach((dels, client) => {
        for (const d of dels) {
            for (let clock = d.clock; clock < d.clock + d.len && !error; clock++) {
                const id = Y.createID(client, clock)
                if (!known(id)) { if (!clientIds.has(client)) error = 'deletes unknown content'; continue }
                const item = Y.getItem(store, id) as Y.Item
                if (item.deleted) continue
                if (item.parent === text) { if (!inRanges(ownPending, client, clock)) error = 'deletes text that is not own pending insertion' }
                else if (item.parent === map) { if (!item.parentSub || map.get(item.parentSub)?.by !== sender) error = 'removes another person\'s entry' }
                else error = 'deletes outside the note'
            }
        }
    })
    return error
}
