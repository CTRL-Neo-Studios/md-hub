import { createError, defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { requireDriveFile } from '#layers/drive/server/utils/nodes'
import { useBlob } from '#layers/drive/server/utils/blob'

// Raster images may show inline; everything else downloads, so uploaded HTML or SVG never runs on this origin.
const inlineTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])

export default defineHandler(async (event) => {
	const { node, key } = await requireDriveFile(await requireDriveAccess(event), uuidParam(event, 'nodeId'))
	const bytes = await useBlob().get(key)
	if (!bytes) throw createError({ statusCode: 404, statusMessage: 'File content is missing' })
	const type = node.mimeType ?? 'application/octet-stream'
	return new Response(bytes, {
		headers: {
			'content-type': type,
			'content-disposition': `${inlineTypes.has(type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(node.name)}`,
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, no-store',
		},
	})
})
