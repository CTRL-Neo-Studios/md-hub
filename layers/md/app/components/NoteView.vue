<script setup lang="ts">
import type { GuestIdentity, NodeRole } from '#layers/drive/shared/utils/drive'
import type { NotePerson } from '#layers/md/app/utils/presence'

// A note with its comments beside it, for members and through share links alike.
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
</script>

<template>
	<div class="flex flex-col gap-6 lg:flex-row">
		<div class="min-w-0 flex-1">
			<NoteEditor
				ref="editor"
				v-model:people="people"
				v-model:read-only="readOnly"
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
				@comments-changed="comments.refresh()"
			/>
		</div>
		<aside class="lg:w-80 lg:shrink-0">
			<NoteComments
				v-model:active-thread="activeThread"
				:comments="comments"
				:positions="positions"
				:me="me"
				:can-comment="hasNodeRole(myRole, 'commenter')"
				:can-moderate="hasNodeRole(myRole, 'editor')"
				:has-selection="hasSelection"
				:anchor-selection="() => editor?.anchorSelection() ?? null"
			/>
		</aside>
	</div>
</template>
