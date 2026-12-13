<script setup lang="ts">
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { StateEffect, Transaction } from '@codemirror/state'
import { bodyLineAfter, forceSource, listRenumbering, type InternalLink, type InternalLinkClickDetail } from '@type32/codemirror-rich-obsidian-editor'
import type { DriveItem, GuestIdentity, NodeRole, ThreadView } from '#layers/drive/shared/utils/drive'
import { EditorImageEmbedComponent } from '#components'
import type { NotePerson } from '#layers/md/app/utils/presence'
import { createAnchor, resolveAnchor } from '#layers/md/shared/anchors'
import { cleanText, marksOf, review, type Suggestion } from '#layers/md/shared/suggestions'
import { suggestCollab, suggestConfig, suggestionsField } from '#layers/md/shared/suggest-editor'

const props = defineProps<{
	workspaceId: string
	nodeId: string
	parentId: string | null
	/** Where the note's files are read: `/api/v1/workspaces/<slug>` for members, `/api/v1/links/<token>` through a link. */
	api: string
	/** The share link the note was opened through; members have none. Only members upload pasted images. */
	linkToken?: string
	/** The page of another note, `{node}` filled in. */
	notePage: string
	me: GuestIdentity
	/** The note's comment threads; open ones are highlighted. */
	threads: ThreadView[]
}>()
/** The server says when the note's `comments` or `versions` change (rooms.ts, `notifyRoom`). */
const emit = defineEmits<{ roomMessage: [type: string] }>()
/** Who else has the note open, and whether this user may only read. */
const people = defineModel<NotePerson[]>('people', { default: () => [] })
const readOnly = defineModel<boolean>('readOnly', { default: true })
/** The role the room gave this connection: commenters write suggestions only. */
const role = defineModel<NodeRole | null>('role', { default: null })
/** Whether an editor's typing becomes suggestions (commenters always suggest). */
const suggesting = defineModel<boolean>('suggesting', { default: false })
/** The pending suggestions in document order. */
const suggestions = defineModel<Suggestion[]>('suggestions', { default: () => [] })
/** The thread picked in the editor or in the comments panel. */
const activeThread = defineModel<string | null>('activeThread', { default: null })
/** Where each thread starts in the text now; null once its text is gone. */
const positions = defineModel<Record<string, number | null>>('positions', { default: () => ({}) })
/** Whether some text is selected (what a new comment would be on). */
const hasSelection = defineModel<boolean>('hasSelection', { default: false })
const toast = useToast()

// --- the room -------------------------------------------------------------------------------------
const document = new Y.Doc()
const text = document.getText('content')
// A delete mark changes no text, so undo covers the suggestions too.
const undoManager = new Y.UndoManager([text, marksOf(document)])
const status = ref<'connecting' | 'ready' | 'denied' | 'refused'>('connecting')
const synced = ref(false)
const isSuggesting = () => role.value === 'commenter' || suggesting.value
// Shown once synced and the role is known: a commenter must not type before their edits become suggestions.
watch([synced, role], () => {
	if (synced.value && role.value && status.value === 'connecting') {
		doc.value = text.toString()
		status.value = 'ready'
	}
})
const provider: HocuspocusProvider = new HocuspocusProvider({
	url: `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/v1/rooms`,
	name: `${props.workspaceId}/${props.nodeId}`,
	document,
	// Members are known by the session cookie, and Hocuspocus still expects a token; a link's token is checked by the room.
	token: props.linkToken ?? 'session',
	onAuthenticated: ({ scope }) => { readOnly.value = scope === 'readonly' },
	onAuthenticationFailed: () => { status.value = 'denied' },
	onSynced: ({ state }) => {
		if (state) synced.value = true
	},
	// The server closes the room when access in the workspace changes: authenticate again to learn the new role.
	// A refused suggestion (rooms.ts, `refusedReason`) would be refused again: this copy of the note is stale.
	onClose: ({ event }) => {
		if (event.reason === 'suggestion-refused') status.value = 'refused'
		else void provider.authenticate()
	},
	onStateless: ({ payload }) => {
		const message = JSON.parse(payload) as { type?: unknown, role?: NodeRole }
		if (message.type === 'role') role.value = message.role ?? null
		else if (typeof message.type === 'string') emit('roomMessage', message.type)
	},
})
onBeforeUnmount(() => {
	provider.destroy()
	document.destroy()
})

// --- presence -------------------------------------------------------------------------------------
provider.awareness?.setLocalStateField('user', { name: props.me.name, color: props.me.color, colorLight: `${props.me.color}33` })
provider.awareness?.on('change', () => {
	people.value = [...provider.awareness!.getStates().entries()]
		.filter(([clientId, state]) => clientId !== document.clientID && state.user)
		.map(([clientId, state]) => ({ clientId, name: state.user.name, color: state.user.color }))
})
// One peer renumbers ordered lists: the lowest client id among those editing (a reader's fix would be refused,
// a suggester's would become a suggestion).
const canEdit = () => !readOnly.value && !isSuggesting()
watch([readOnly, role, suggesting], () => provider.awareness?.setLocalStateField('canEdit', canEdit()))
const isLeader = () => canEdit() && Math.min(...[...provider.awareness!.getStates()]
	.filter(([clientId, state]) => clientId === document.clientID || state.canEdit)
	.map(([clientId]) => clientId)) === document.clientID

// --- links and images -----------------------------------------------------------------------------
type FileRef = Pick<DriveItem, 'id' | 'name' | 'mimeType'>
const { data: notes } = useFetch<FileRef[]>(`${props.api}/files`, { query: { type: 'text/markdown' } })
const { data: images, refresh: refreshImages } = useFetch<FileRef[]>(`${props.api}/files`, { query: { type: 'image/' } })
const imageEmbed = markRaw(EditorImageEmbedComponent)
// shortcut: notes are linked by name; with two notes of one name in different folders, the first one wins.
const links = computed<InternalLink[]>(() => [
	...(notes.value ?? []).map(n => ({ name: n.name.replace(/\.md$/i, ''), referenceId: n.id })),
	...(images.value ?? []).map(i => ({ name: i.name, referenceId: i.id, filePath: `${props.api}/nodes/${i.id}/content`, embedComponent: imageEmbed })),
])
function openLink(detail: InternalLinkClickDetail) {
	const target = links.value.find(l => l.name === detail.target || l.filePath === detail.target)
	if (target && notes.value?.some(n => n.id === target.referenceId)) return navigateTo(props.notePage.replace('{node}', target.referenceId))
}

/** Uploads images next to the note and embeds them where they were pasted or dropped. */
async function insertImages(view: EditorView, files: File[], at: number, pasted: boolean) {
	const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
	const names: string[] = []
	for (const [i, file] of files.entries()) {
		const name = pasted ? `Pasted image ${stamp}${i ? `-${i}` : ''}.${file.type.split('/')[1] ?? 'png'}` : file.name
		const form = new FormData()
		form.append('files', new File([file], name, { type: file.type }))
		try {
			const created = await $fetch<DriveItem[]>(`${props.api}/files`, { method: 'POST', body: form, query: props.parentId ? { parent: props.parentId } : {} })
			names.push(created[0]!.name)
		} catch (error) {
			toast.add({ color: 'error', icon: 'i-lucide-circle-alert', title: (error as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Could not upload the image' })
		}
	}
	if (!names.length) return
	await refreshImages()
	const pos = Math.min(at, view.state.doc.length)
	view.dispatch({ changes: { from: pos, insert: names.map(n => `![[${n}]]`).join('\n') }, userEvent: 'input.paste' })
}
// Uploading is an editor's write: a commenter's image would be refused.
const imageFiles = (list?: FileList | null) => props.linkToken || role.value === 'commenter' ? [] : [...(list ?? [])].filter(f => f.type.startsWith('image/'))
const imageDrops = EditorView.domEventHandlers({
	paste(event, view) {
		const files = imageFiles(event.clipboardData?.files)
		if (!files.length || readOnly.value) return false
		event.preventDefault()
		void insertImages(view, files, view.state.selection.main.head, true)
		return true
	},
	drop(event, view) {
		const files = imageFiles(event.dataTransfer?.files)
		if (!files.length || readOnly.value) return false
		event.preventDefault()
		void insertImages(view, files, view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head, false)
		return true
	},
})

// --- comments -------------------------------------------------------------------------------------
let view: EditorView | undefined
const refreshMarks = StateEffect.define<null>()
// Ranges come from the Yjs anchors, read after yCollab (listed before this) has written the change into `text`.
const commentMarks = ViewPlugin.fromClass(class {
	decorations: DecorationSet
	constructor(readonly editorView: EditorView) {
		view = editorView
		this.decorations = this.build()
	}

	update(update: ViewUpdate) {
		if (update.docChanged || update.transactions.some(tr => tr.effects.some(e => e.is(refreshMarks)))) this.decorations = this.build()
	}

	destroy() {
		if (view === this.editorView) view = undefined
	}

	build() {
		const length = this.editorView.state.doc.length
		const found: Record<string, number | null> = {}
		const marks = []
		for (const thread of props.threads) {
			const range = resolveAnchor(text, thread.anchor)
			found[thread.id] = range?.from ?? null
			if (!range || thread.resolvedAt || range.to > length) continue
			const active = thread.id === activeThread.value
			marks.push(Decoration.mark({ class: active ? 'cm-comment cm-comment-active' : 'cm-comment', attributes: { 'data-thread': thread.id } }).range(range.from, range.to))
		}
		positions.value = found
		return Decoration.set(marks, true)
	}
}, {
	decorations: plugin => plugin.decorations,
	eventHandlers: {
		click(event) {
			const id = (event.target as HTMLElement).closest('[data-thread]')?.getAttribute('data-thread')
			if (id) activeThread.value = id
		},
	},
})
watch([() => props.threads, activeThread], () => view?.dispatch({ effects: refreshMarks.of(null) }))
// Picked in the panel: bring its text into view.
watch(activeThread, (id) => {
	const range = id && view ? resolveAnchor(text, props.threads.find(t => t.id === id)?.anchor) : null
	if (range && view) view.dispatch({ effects: EditorView.scrollIntoView(range.from, { y: 'center' }) })
})
const selectionWatch = EditorView.updateListener.of((update) => {
	if (update.selectionSet || update.docChanged) hasSelection.value = !update.state.selection.main.empty
})
const commentTheme = EditorView.baseTheme({
	'.cm-comment': { backgroundColor: 'rgb(255 197 61 / 0.22)', borderBottom: '2px solid rgb(255 197 61 / 0.8)', cursor: 'pointer' },
	'.cm-comment-active': { backgroundColor: 'rgb(255 197 61 / 0.5)' },
})

/** The selected text as a new comment's anchor and quote; null without a selection. */
function anchorSelection() {
	const selection = view?.state.selection.main
	if (!selection || selection.empty) return null
	return { anchor: createAnchor(text, selection.from, selection.to), quote: text.toString().slice(selection.from, selection.to) }
}

// --- suggestions ----------------------------------------------------------------------------------
const suggestionsWatch = ViewPlugin.define((editorView) => {
	suggestions.value = editorView.state.field(suggestionsField).list
	return {
		update(update: ViewUpdate) {
			const list = update.state.field(suggestionsField).list
			if (list !== update.startState.field(suggestionsField).list) suggestions.value = list
		},
	}
})
const suggestionAt = (id: string) => suggestions.value.find(s => s.id === id)
/** Selects the suggestion's text and brings it into view. */
function focusSuggestion(id: string) {
	const found = suggestionAt(id)
	if (found && view) view.dispatch({ selection: { anchor: found.from, head: found.to }, effects: EditorView.scrollIntoView(found.from, { y: 'center' }) })
}
/** The anchor of a reply thread on a suggestion: its text, and its id. */
function anchorSuggestion(id: string) {
	const found = suggestionAt(id)
	return found ? { anchor: { ...createAnchor(text, found.from, found.to), suggestion: id }, quote: found.inserted || found.deleted } : null
}

defineExpose({
	anchorSelection,
	anchorSuggestion,
	focusSuggestion,
	/** Accepts or rejects one suggestion, or all; authors reject (withdraw) their own. */
	review: (accept: boolean, id?: string) => review(text, accept, id),
	currentText: () => cleanText(text),
})

// --- the editor -----------------------------------------------------------------------------------
// Built once per note: a new `yCollab` per render breaks undo. The mode is read when an edit is made.
const extensions = [
	suggestCollab(text, provider.awareness, { undoManager }),
	suggestConfig.of({ by: props.me.id, name: props.me.name, get suggesting() { return isSuggesting() } }),
	suggestionsWatch,
	// Blocks holding a pending suggestion show their source, so the marks are visible to everyone.
	forceSource.compute([suggestionsField], state => state.field(suggestionsField).list),
	listRenumbering.of(() => isLeader()),
	bodyLineAfter.of(tr => !!tr.annotation(Transaction.userEvent)),
	imageDrops,
	commentMarks,
	commentTheme,
	selectionWatch,
]
const doc = ref('')
// `disabled` is read when the editor mounts: a role change mounts a new one on the current text.
watch(readOnly, () => (doc.value = text.toString()))
</script>

<template>
	<UAlert
		v-if="status === 'denied'"
		color="error"
		variant="subtle"
		icon="i-lucide-lock"
		title="You no longer have access to this note."
	/>
	<UAlert
		v-else-if="status === 'refused'"
		color="warning"
		variant="subtle"
		icon="i-lucide-triangle-alert"
		title="Your last change could not be saved."
		description="You may only suggest changes here. Reload the note to continue."
		:actions="[{ label: 'Reload', icon: 'i-lucide-refresh-cw', onClick: () => reloadNuxtApp() }]"
	/>
	<div v-else-if="status === 'connecting'" class="flex flex-col gap-3">
		<USkeleton class="h-8 w-1/2" />
		<USkeleton class="h-4 w-full" />
		<USkeleton class="h-4 w-5/6" />
	</div>
	<Editor
		v-else
		:key="readOnly ? 'read' : 'write'"
		v-model="doc"
		:extensions="extensions"
		:history="false"
		:disabled="readOnly"
		:internal-link-map="links"
		class="w-full"
		@internal-link-click="openLink"
	/>
</template>
