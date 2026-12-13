import { defineHandler, getRouterParam } from 'nuxt/server'
import { uuidParam } from '#layers/drive/server/utils/http'
import { publishedAttachment } from '#layers/drive/server/utils/publications'

// A file a published page shows; anything not in the page's attachments is 404.
export default defineHandler(async event =>
	publishedAttachment(getRouterParam(event, 'workspace') ?? '', getRouterParam(event, 'slug') ?? '', uuidParam(event, 'nodeId')))
