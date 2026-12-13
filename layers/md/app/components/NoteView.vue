<script setup lang="ts">
import type { GuestIdentity, NodeRole, VersionView } from '#layers/drive/shared/utils/drive'
import type { NotePerson } from '#layers/md/app/utils/presence'
import type { Suggestion } from '#layers/md/shared/suggestions'

// A note with its comments (and, for members, its history) beside it, for members and through share links alike.
const props = defineProps<{
	workspaceId: string
	nodeId: string
	parentId: string | null
	/** As for `NoteEditor`. */
	api: string
	linkToken?: string
	notePage: string
	me: GuestIdentity
	/** The caller's role on the note when the page loaded. */
	myRole: NodeRole
}>()
const people = defineModel<NotePerson[]>('people', { default: () => [] })
const readOnly = defineModel<boolean>('readOnly', { default: true })

const comments = useNoteComments(props.api, props.nodeId)
const activeThread = ref<string | null>(null)
const positions = ref<Record<string, number | null>>({})
const hasSelection = ref(false)
const editor = useTemplateRef('editor')
/** The role the room gave (live), and the pending suggestions. */
const role = ref<NodeRole | null>(null)
const suggesting = ref(false)
const suggestions = ref<Suggestion[]>([])
const canEdit = computed(() => !readOnly.value && hasNodeRole(role.value, 'editor'))
const modes = [{ label: 'Editing', value: 'editing', icon: 'i-lucide-pencil' }, { label: 'Suggesting', value: 'suggesting', icon: 'i-lucide-message-square-diff' }]
const mode = computed({
	get: () => (suggesting.value || !canEdit.value ? 'suggesting' : 'editing'),
	set: (value: string) => { suggesting.value = value === 'suggesting' },
})

// Versions are for members only: a share link must not show text removed before the note was shared.
const tabs = props.linkToken
	? [{ label: 'Comments', value: 'comments' }]
	: [{ label: 'Comments', value: 'comments' }, { label: 'History', value: 'history' }]
const tab = ref('comments')
const history = useTemplateRef('history')
const version = ref<VersionView | null>(null)
const versionText = ref<string>()
const currentText = ref('')
watch(version, async (picked) => {
	versionText.value = undefined
	if (!picked) return
	currentText.value = editor.value?.currentText() ?? ''
	versionText.value = await $fetch<string>(`${props.api}/nodes/${props.nodeId}/versions/${picked.id}/content`, { responseType: 'text' })
})
watch(tab, (value) => {
	if (value !== 'history') version.value = null
})

function onRoomMessage(type: string) {
	if (type === 'comments') void comments.refresh()
	if (type === 'versions') void history.value?.refresh()
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
	<div class="flex flex-col gap-6 lg:flex-row">
		<div class="min-w-0 flex-1">
			<div v-if="version" class="flex flex-col gap-3">
				<div class="flex items-center gap-2">
					<p class="flex-1 text-sm">
						<span class="font-medium">{{ version.label ?? 'Version' }}</span>
						<span class="text-muted"> from {{ when(version.createdAt) }}. Green is in this version, red only in the current text.</span>
					</p>
					<UButton label="Back to the note" icon="i-lucide-x" size="sm" color="neutral" variant="outline" @click="version = null" />
				</div>
				<NoteVersionDiff v-if="versionText !== undefined" :version="versionText" :current="currentText" />
				<USkeleton v-else class="h-40 w-full" />
			</div>
			<!-- Kept mounted while a version is shown: it holds the connection to the room. -->
			<div v-show="!version" class="flex flex-col gap-3">
				<div v-if="role && !readOnly" class="flex justify-end">
					<UTabs v-if="canEdit" v-model="mode" :items="modes" :content="false" size="xs" />
					<UBadge v-else label="Suggesting" icon="i-lucide-message-square-diff" color="neutral" variant="subtle" />
				</div>
				<NoteEditor
					ref="editor"
					v-model:people="people"
					v-model:read-only="readOnly"
					v-model:role="role"
					v-model:suggesting="suggesting"
					v-model:suggestions="suggestions"
					v-model:active-thread="activeThread"
					v-model:positions="positions"
					v-model:has-selection="hasSelection"
					:workspace-id="workspaceId"
					:node-id="nodeId"
					:parent-id="parentId"
					:api="api"
					:link-token="linkToken"
					:note-page="notePage"
					:me="me"
					:threads="comments.threads.value"
					@room-message="onRoomMessage"
				/>
			</div>
		</div>
		<aside class="flex flex-col gap-3 lg:w-80 lg:shrink-0">
			<UTabs v-if="tabs.length > 1" v-model="tab" :items="tabs" :content="false" size="sm" />
			<NoteComments
				v-if="tab === 'comments'"
				v-model:active-thread="activeThread"
				:comments="comments"
				:positions="positions"
				:me="me"
				:can-comment="hasNodeRole(myRole, 'commenter')"
				:can-moderate="hasNodeRole(myRole, 'editor')"
				:has-selection="hasSelection"
				:anchor-selection="() => editor?.anchorSelection() ?? null"
				:suggestions="suggestions"
				:can-review="canEdit"
				:review="(accept, id) => editor?.review(accept, id)"
				:focus-suggestion="id => editor?.focusSuggestion(id)"
				:anchor-suggestion="id => editor?.anchorSuggestion(id) ?? null"
			/>
			<NoteHistory
				v-else
				ref="history"
				v-model:selected="version"
				:api="api"
				:node-id="nodeId"
				:can-edit="canEdit"
			/>
		</aside>
	</div>
</template>
