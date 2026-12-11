<script setup lang="ts">
// Phase 0 spike: peer A edits, peer B suggests (candidate A', ID-range marks). Throwaway.
import * as Y from 'yjs'
import { Awareness } from 'y-protocols/awareness'
import { cleanText, review, suggestCollab } from './suggest-ids'

const SEED = `---
status: draft
tags:
  - lab
---
# Suggestions

Plain paragraph with **bold** and a [[My Note]] link.

- first item
- second item

1. one
2. two

> [!note] Callout
> Body of the callout

| a | b |
| - | - |
| c | d |

\`\`\`js
const x = 1
\`\`\`

End
`

function peer(name: string, suggesting: boolean) {
	const doc = new Y.Doc()
	const text = doc.getText('content')
	const awareness = new Awareness(doc)
	awareness.setLocalStateField('user', { name, color: suggesting ? '#e5484d' : '#30a46c', colorLight: '#0000' })
	return { name, doc, text, awareness, model: ref(''), suggesting }
}
const A = peer('A', false), B = peer('B', true)
A.text.insert(0, SEED)
Y.applyUpdate(B.doc, Y.encodeStateAsUpdate(A.doc))
for (const [from, to] of [[A, B], [B, A]] as const)
	from.doc.on('update', (u: Uint8Array, origin: unknown) => { if (origin !== 'relay') Y.applyUpdate(to.doc, u, 'relay') })
for (const p of [A, B]) p.model.value = p.text.toString()

const extA = [suggestCollab(A.text, A.awareness, { user: 'A', suggesting: false })]
const extB = [suggestCollab(B.text, B.awareness, { user: 'B', suggesting: true })]
const links = [{ name: 'My Note', filePath: '/my-note.md', referenceId: 'my-note' }]
const clean = ref('')
const editorA = ref(), editorB = ref()
const refreshClean = () => { clean.value = cleanText(A.text) }
A.doc.on('update', refreshClean)
refreshClean()
if (import.meta.client) Object.assign(window, { __spike: { Y, A, B, review, cleanText, views: () => [editorA.value?.view, editorB.value?.view] } })
</script>

<template>
	<div class="p-6 flex flex-col gap-4">
		<div class="flex items-center gap-3">
			<UButton label="Accept all (A)" data-testid="accept" @click="review(A.text, true)" />
			<UButton label="Reject all (A)" color="error" variant="outline" data-testid="reject" @click="review(A.text, false)" />
		</div>
		<div class="grid grid-cols-2 gap-6">
			<div class="flex flex-col gap-2">
				<div class="text-sm text-muted">Peer A, editing</div>
				<Editor ref="editorA" v-model="A.model.value" class="w-full" :extensions="extA" :history="false" :fold-gutter="false" :internal-link-map="links" />
			</div>
			<div class="flex flex-col gap-2">
				<div class="text-sm text-muted">Peer B, suggesting</div>
				<Editor ref="editorB" v-model="B.model.value" class="w-full" :extensions="extB" :history="false" :fold-gutter="false" :internal-link-map="links" />
			</div>
		</div>
		<pre class="text-xs whitespace-pre-wrap border border-default p-2" data-testid="clean">{{ clean }}</pre>
	</div>
</template>
