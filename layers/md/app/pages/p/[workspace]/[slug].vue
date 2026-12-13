<script setup lang="ts">
// A published note: public, no sign-in, server-rendered. The HTML is sanitized on the server (server/utils/publish.ts).
const route = useRoute()
type Page = { html: string, title: string, description?: string, workspaceName: string, publishedAt: string }
const { data: page, error } = await useFetch<Page>(`/api/v1/published/${route.params.workspace}/${route.params.slug}`)
if (error.value?.statusCode === 404 || !page.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage, fatal: true })

useSeoMeta({ title: page.value.title, description: page.value.description, ogTitle: page.value.title, ogDescription: page.value.description })
const published = new Date(page.value.publishedAt).toLocaleDateString('en', { dateStyle: 'long', timeZone: 'UTC' })
</script>

<template>
	<UMain class="px-4 py-10">
		<article class="published mx-auto max-w-3xl">
			<!-- eslint-disable-next-line vue/no-v-html -->
			<div v-html="page!.html" />
			<footer class="mt-12 border-t border-default pt-4 text-sm text-muted">
				{{ page!.workspaceName }}, published {{ published }}
			</footer>
		</article>
	</UMain>
</template>

<style>
.published { line-height: 1.7; color: var(--ui-text); }
.published h1, .published h2, .published h3, .published h4 { color: var(--ui-text-highlighted); font-weight: 700; line-height: 1.25; margin: 1.6em 0 0.6em; }
.published h1 { font-size: 2.1rem; margin-top: 0; }
.published h2 { font-size: 1.6rem; }
.published h3 { font-size: 1.3rem; }
.published p, .published ul, .published ol, .published pre, .published blockquote, .published table, .published .callout { margin: 0 0 1em; }
.published ul { list-style: disc; padding-left: 1.5em; }
.published ol { list-style: decimal; padding-left: 1.5em; }
.published li.task-list-item { list-style: none; margin-left: -1.5em; }
.published a { color: var(--ui-primary); text-decoration: underline; }
.published .wikilink:not(a) { color: var(--ui-text-muted); }
.published .tag { color: var(--ui-primary); }
.published mark { background: rgb(255 197 61 / 0.4); color: inherit; }
.published code { font-family: var(--font-mono); font-size: 0.9em; background: var(--ui-bg-elevated); padding: 0.1em 0.3em; border-radius: 4px; }
.published pre { background: var(--ui-bg-elevated); padding: 1em; border-radius: 8px; overflow-x: auto; }
.published pre code { background: none; padding: 0; }
.published blockquote, .published .callout { border-left: 3px solid var(--ui-border-accented); padding-left: 1em; color: var(--ui-text-muted); }
.published .callout { border-color: var(--ui-primary); background: var(--ui-bg-elevated); padding: 0.75em 1em; border-radius: 6px; }
.published .callout-title { font-weight: 600; margin: 0; color: var(--ui-text-highlighted); }
.published img { max-width: 100%; border-radius: 6px; }
.published table { border-collapse: collapse; }
.published th, .published td { border: 1px solid var(--ui-border); padding: 0.4em 0.8em; }
.published hr { border-color: var(--ui-border); margin: 2em 0; }
</style>
