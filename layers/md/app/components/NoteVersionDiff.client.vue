<script setup lang="ts">
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { unifiedMergeView } from '@codemirror/merge'

// A version, read-only, with its differences from the current text: what restoring it would change.
const props = defineProps<{ version: string, current: string }>()
const host = useTemplateRef<HTMLElement>('host')
let view: EditorView | undefined

function mount() {
	view?.destroy()
	view = new EditorView({
		parent: host.value!,
		state: EditorState.create({
			doc: props.version,
			extensions: [
				EditorState.readOnly.of(true),
				EditorView.editable.of(false),
				EditorView.lineWrapping,
				markdown(),
				unifiedMergeView({ original: props.current, mergeControls: false, gutter: true }),
			],
		}),
	})
}
onMounted(mount)
watch(() => [props.version, props.current], mount)
onBeforeUnmount(() => view?.destroy())
</script>

<template>
	<div ref="host" class="rounded-md border border-default text-sm [&_.cm-editor]:outline-none" />
</template>
