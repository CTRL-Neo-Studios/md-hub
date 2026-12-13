export default defineAppConfig({
	drive: {
		open: { 'text/markdown': '/w/{workspace}/n/{node}' },
		openLink: { 'text/markdown': '/s/{token}/n/{node}' },
		create: [{ label: 'New note', icon: 'i-lucide-file-pen-line', mimeType: 'text/markdown', extension: '.md' }],
	},
})
