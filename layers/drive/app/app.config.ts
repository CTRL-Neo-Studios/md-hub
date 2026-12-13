// Apps built on the drive (layers/md) extend these from their own app.config.ts; the drive never imports them.
export default defineAppConfig({
	drive: {
		/** The page that opens a file type; `{workspace}` and `{node}` are filled in. Other files download. */
		open: {} as Record<string, string>,
		/** The same through a share link; `{token}` and `{node}` are filled in. */
		openLink: {} as Record<string, string>,
		/** "New …" actions in the file browser: each creates an empty file of its type and opens it. */
		create: [] as { label: string, icon: string, mimeType: string, extension: string }[],
	},
})
