<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import { colorOf, type GuestIdentity, type ThreadView } from '#layers/drive/shared/utils/drive'
import type { TextAnchor } from '#layers/md/shared/anchors'
import type { Suggestion } from '#layers/md/shared/suggestions'
import type { NoteComments } from '#layers/md/app/composables/useNoteComments'

const props = defineProps<{
	comments: NoteComments
	/** Where each thread starts in the note now; null once its text is gone (from `NoteEditor`). */
	positions: Record<string, number | null>
	me: GuestIdentity
	canComment: boolean
	/** Editors delete other people's comments. */
	canModerate: boolean
	hasSelection: boolean
	/** Makes the anchor of a new thread from the editor's selection. */
	anchorSelection: () => { anchor: TextAnchor, quote: string } | null
	/** Pending suggestions in document order (from `NoteEditor`). */
	suggestions: Suggestion[]
	/** Editors accept and reject; authors withdraw their own. */
	canReview: boolean
	review: (accept: boolean, id?: string) => void
	focusSuggestion: (id: string) => void
	/** The anchor of a reply thread on a suggestion (it carries the suggestion's id). */
	anchorSuggestion: (id: string) => { anchor: TextAnchor & { suggestion: string }, quote: string } | null
}>()
const activeThread = defineModel<string | null>('activeThread', { default: null })

// Replies to a suggestion are a thread whose anchor names it; shown on the suggestion while it is pending.
const suggestionOf = (t: ThreadView) => (t.anchor as { suggestion?: unknown } | null)?.suggestion
const threadOf = (id: string) => props.comments.threads.value.find(t => suggestionOf(t) === id)
const pending = computed(() => new Set(props.suggestions.map(s => s.id)))
const suggestionReplies = ref<Record<string, string>>({})
async function replyToSuggestion(id: string) {
	const body = suggestionReplies.value[id] ?? ''
	const thread = threadOf(id)
	const picked = thread ? null : props.anchorSuggestion(id)
	const sent = thread ? await props.comments.reply(thread.id, body) : picked && await props.comments.start(picked.anchor, picked.quote, body)
	if (sent) suggestionReplies.value[id] = ''
}

const showResolved = ref(false)
const threads = computed(() => props.comments.threads.value
	.filter(t => (showResolved.value || !t.resolvedAt) && !pending.value.has(suggestionOf(t) as string))
	// Document order; threads whose text is gone come last.
	.map(t => ({ ...t, at: props.positions[t.id] ?? null }))
	.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity)))

const draft = ref<{ anchor: TextAnchor, quote: string, body: string } | null>(null)
function startDraft() {
	const picked = props.anchorSelection()
	if (picked) draft.value = { ...picked, body: '' }
}
async function postDraft() {
	if (draft.value && await props.comments.start(draft.value.anchor, draft.value.quote, draft.value.body)) draft.value = null
}

const replies = ref<Record<string, string>>({})
async function reply(threadId: string) {
	if (await props.comments.reply(threadId, replies.value[threadId] ?? '')) replies.value[threadId] = ''
}
const editing = ref<{ id: string, body: string } | null>(null)
async function saveEdit() {
	if (editing.value && await props.comments.edit(editing.value.id, editing.value.body)) editing.value = null
}

const cards = useTemplateRef<HTMLElement[]>('cards')
// Picked in the editor: bring its card into view.
watch(activeThread, id => cards.value?.find(c => c.dataset.thread === id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
const when = (iso: string | number) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const isMine = (comment: ThreadView['comments'][number]) => comment.author.id === props.me.id

// --- right-click menus ----------------------------------------------------------------------------
// One menu for the panel: the panel's own, replaced by a card's (and a comment's inside it) as the event bubbles up.
const { copy } = useClipboard()
const menu = shallowRef<ContextMenuItem[][]>([])
const handled = new WeakSet<Event>()
// The open menu keeps focus inside itself, so a reply box is focused only after the menu has gone.
let focusAfterClose: string | null = null
const focusIn = (selector: string) => (focusAfterClose = selector)
function onMenuOpen(open: boolean) {
	const selector = focusAfterClose
	if (open || !selector) return
	focusAfterClose = null
	setTimeout(() => document.querySelector<HTMLTextAreaElement>(`${selector} textarea`)?.focus(), 200)
}

const panelItems = (): ContextMenuItem[][] => [
	props.canComment && !draft.value ? [{ label: 'Comment on selection', icon: 'i-lucide-message-square-plus', disabled: !props.hasSelection, onSelect: startDraft }] : [],
	props.canReview && props.suggestions.length
		? [
				{ label: 'Accept all suggestions', icon: 'i-lucide-check-check', onSelect: () => props.review(true) },
				{ label: 'Reject all suggestions', icon: 'i-lucide-x', onSelect: () => props.review(false) },
			]
		: [],
	[{ label: 'Show resolved', type: 'checkbox', checked: showResolved.value, onUpdateChecked: (checked: boolean) => (showResolved.value = checked) }],
]
function threadItems(thread: ThreadView): ContextMenuItem[][] {
	return [
		[
			{ label: 'Show in note', icon: 'i-lucide-text-cursor', onSelect: () => (activeThread.value = thread.id) },
			{ label: 'Copy quoted text', icon: 'i-lucide-copy', onSelect: () => copy(thread.quote) },
		],
		props.canComment
			? [
					...(thread.resolvedAt
						? []
						: [{ label: 'Reply', icon: 'i-lucide-reply', onSelect: () => {
								activeThread.value = thread.id
								focusIn(`[data-thread="${thread.id}"]`)
							} }]),
					{ label: thread.resolvedAt ? 'Reopen' : 'Resolve', icon: thread.resolvedAt ? 'i-lucide-rotate-ccw' : 'i-lucide-check', onSelect: () => props.comments.resolve(thread.id, !thread.resolvedAt) },
				]
			: [],
	]
}
function commentItems(comment: ThreadView['comments'][number]): ContextMenuItem[][] {
	return [[
		{ label: 'Copy comment', icon: 'i-lucide-copy', onSelect: () => copy(comment.body) },
		...(props.canComment && isMine(comment) ? [{ label: 'Edit comment', icon: 'i-lucide-pencil', onSelect: () => (editing.value = { id: comment.id, body: comment.body }) }] : []),
		...(props.canComment && (isMine(comment) || props.canModerate) ? [{ label: 'Delete comment', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => props.comments.remove(comment.id) }] : []),
	]]
}
function suggestionItems(s: Suggestion): ContextMenuItem[][] {
	return [
		[
			{ label: 'Show in note', icon: 'i-lucide-text-cursor', onSelect: () => props.focusSuggestion(s.id) },
			...(props.canComment ? [{ label: 'Reply', icon: 'i-lucide-reply', onSelect: () => focusIn(`[data-suggestion="${s.id}"]`) }] : []),
		],
		props.canReview
			? [
					{ label: 'Accept', icon: 'i-lucide-check', color: 'success' as const, onSelect: () => props.review(true, s.id) },
					{ label: 'Reject', icon: 'i-lucide-x', color: 'error' as const, onSelect: () => props.review(false, s.id) },
				]
			: s.by === props.me.id ? [{ label: 'Withdraw', icon: 'i-lucide-undo-2', onSelect: () => props.review(false, s.id) }] : [],
	]
}
function onComment(event: Event, thread: ThreadView, comment: ThreadView['comments'][number]) {
	handled.add(event)
	menu.value = [...commentItems(comment), ...threadItems(thread)]
}
function onCard(event: Event, items: ContextMenuItem[][]) {
	if (!handled.has(event)) menu.value = items
}
</script>

<template>
	<!-- On closing, the menu would put focus back where it was opened, taking it from the reply box "Reply" focuses. -->
	<UContextMenu :items="menu" :content="{ onCloseAutoFocus: (e: Event) => e.preventDefault() }" @update:open="onMenuOpen">
	<div class="flex flex-col gap-3" @contextmenu.capture="menu = panelItems()">
		<div class="flex items-center gap-2">
			<h2 class="flex-1 text-sm font-semibold">
				Comments
			</h2>
			<USwitch v-model="showResolved" size="xs" label="Resolved" />
		</div>
		<UButton
			v-if="canComment && !draft"
			label="Comment on selection"
			icon="i-lucide-message-square-plus"
			color="neutral"
			variant="outline"
			block
			:disabled="!hasSelection"
			@click="startDraft"
		/>
		<form v-if="draft" class="flex flex-col gap-2 rounded-md border border-default p-3" @submit.prevent="postDraft">
			<p class="line-clamp-2 border-l-2 border-warning pl-2 text-xs text-muted">
				{{ draft.quote }}
			</p>
			<UTextarea v-model="draft.body" autoresize :rows="2" placeholder="Add a comment" autofocus aria-label="New comment" />
			<div class="flex justify-end gap-2">
				<UButton label="Cancel" color="neutral" variant="ghost" size="sm" @click="draft = null" />
				<UButton type="submit" label="Comment" size="sm" :disabled="!draft.body.trim()" />
			</div>
		</form>

		<template v-if="suggestions.length">
			<div class="flex items-center gap-1">
				<h3 class="flex-1 text-xs font-semibold text-muted">
					Suggestions
				</h3>
				<template v-if="canReview">
					<UButton label="Accept all" icon="i-lucide-check-check" size="xs" color="neutral" variant="ghost" @click="review(true)" />
					<UButton label="Reject all" icon="i-lucide-x" size="xs" color="neutral" variant="ghost" @click="review(false)" />
				</template>
			</div>
			<div
				v-for="s in suggestions"
				:key="s.id"
				:data-suggestion="s.id"
				class="flex flex-col gap-2 rounded-md border border-l-4 border-default p-3 text-sm"
				:style="{ borderLeftColor: colorOf(s.by) }"
				@click="focusSuggestion(s.id)"
				@contextmenu="onCard($event, suggestionItems(s))"
			>
				<div class="flex items-baseline gap-2">
					<span class="font-medium">{{ s.name }}</span>
					<span class="flex-1 text-xs text-muted">{{ when(s.at) }}</span>
				</div>
				<p class="break-words text-xs">
					<template v-if="s.deleted">
						Delete <del class="text-error">“{{ s.deleted }}”</del>
					</template>
					<template v-if="s.inserted">
						{{ s.deleted ? ' and insert' : 'Insert' }} <ins class="text-success">“{{ s.inserted }}”</ins>
					</template>
				</p>
				<div v-for="c in threadOf(s.id)?.comments ?? []" :key="c.id" class="flex flex-col gap-1">
					<div class="flex items-baseline gap-2">
						<span class="font-medium">{{ c.author.name }}</span>
						<span class="text-xs text-muted">{{ when(c.createdAt) }}</span>
					</div>
					<p class="whitespace-pre-wrap break-words">
						{{ c.body }}
					</p>
				</div>
				<form v-if="canComment" class="flex flex-col gap-2" @submit.prevent="replyToSuggestion(s.id)" @click.stop>
					<UTextarea v-model="suggestionReplies[s.id]" autoresize :rows="1" placeholder="Reply" aria-label="Reply to suggestion" />
				</form>
				<div class="flex justify-end gap-1">
					<UButton
						v-if="canComment && suggestionReplies[s.id]?.trim()"
						label="Reply"
						size="xs"
						@click.stop="replyToSuggestion(s.id)"
					/>
					<template v-if="canReview">
						<UButton label="Accept" icon="i-lucide-check" size="xs" color="success" variant="soft" @click.stop="review(true, s.id)" />
						<UButton label="Reject" icon="i-lucide-x" size="xs" color="error" variant="soft" @click.stop="review(false, s.id)" />
					</template>
					<UButton
						v-else-if="s.by === me.id"
						label="Withdraw"
						icon="i-lucide-undo-2"
						size="xs"
						color="neutral"
						variant="soft"
						@click.stop="review(false, s.id)"
					/>
				</div>
			</div>
		</template>

		<p v-if="!threads.length && !draft" class="text-sm text-muted">
			No comments{{ showResolved ? '' : ' open' }}.
		</p>
		<div
			v-for="thread in threads"
			:key="thread.id"
			ref="cards"
			:data-thread="thread.id"
			class="flex flex-col gap-2 rounded-md border p-3 text-sm"
			:class="thread.id === activeThread ? 'border-warning bg-elevated' : 'border-default'"
			@click="activeThread = thread.id"
			@contextmenu="onCard($event, threadItems(thread))"
		>
			<p v-if="thread.at === null" class="text-xs text-muted">
				Original text removed: <span class="italic">“{{ thread.quote }}”</span>
			</p>
			<p v-else class="line-clamp-2 border-l-2 border-warning pl-2 text-xs text-muted">
				{{ thread.quote }}
			</p>
			<p v-if="thread.resolvedAt" class="text-xs text-muted">
				Resolved by {{ thread.resolvedBy }}
			</p>

			<div v-for="c in thread.comments" :key="c.id" class="flex flex-col gap-1" @contextmenu="onComment($event, thread, c)">
				<div class="flex items-baseline gap-2">
					<span class="font-medium">{{ c.author.name }}</span>
					<span v-if="c.author.kind === 'guest'" class="text-xs text-muted">guest</span>
					<span class="flex-1 text-xs text-muted">{{ when(c.createdAt) }}{{ c.editedAt ? ' (edited)' : '' }}</span>
					<UButton
						v-if="canComment && isMine(c)"
						icon="i-lucide-pencil"
						size="xs"
						color="neutral"
						variant="ghost"
						aria-label="Edit comment"
						@click.stop="editing = { id: c.id, body: c.body }"
					/>
					<UButton
						v-if="canComment && (isMine(c) || canModerate)"
						icon="i-lucide-trash-2"
						size="xs"
						color="neutral"
						variant="ghost"
						aria-label="Delete comment"
						@click.stop="comments.remove(c.id)"
					/>
				</div>
				<form v-if="editing?.id === c.id" class="flex flex-col gap-2" @submit.prevent="saveEdit" @click.stop>
					<UTextarea v-model="editing.body" autoresize :rows="2" aria-label="Edit comment" />
					<div class="flex justify-end gap-2">
						<UButton label="Cancel" color="neutral" variant="ghost" size="xs" @click="editing = null" />
						<UButton type="submit" label="Save" size="xs" :disabled="!editing.body.trim()" />
					</div>
				</form>
				<p v-else class="whitespace-pre-wrap break-words">
					{{ c.body }}
				</p>
			</div>

			<template v-if="canComment">
				<form v-if="thread.id === activeThread && !thread.resolvedAt" class="flex flex-col gap-2" @submit.prevent="reply(thread.id)" @click.stop>
					<UTextarea v-model="replies[thread.id]" autoresize :rows="1" placeholder="Reply" aria-label="Reply" />
					<div class="flex justify-end">
						<UButton type="submit" label="Reply" size="xs" :disabled="!replies[thread.id]?.trim()" />
					</div>
				</form>
				<div class="flex justify-end">
					<UButton
						:label="thread.resolvedAt ? 'Reopen' : 'Resolve'"
						:icon="thread.resolvedAt ? 'i-lucide-rotate-ccw' : 'i-lucide-check'"
						size="xs"
						color="neutral"
						variant="ghost"
						@click.stop="comments.resolve(thread.id, !thread.resolvedAt)"
					/>
				</div>
			</template>
		</div>
	</div>
	</UContextMenu>
</template>
