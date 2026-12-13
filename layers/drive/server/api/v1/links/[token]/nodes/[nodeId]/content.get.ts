import { defineHandler } from 'nuxt/server'
import { requireLinkAccess, uuidParam } from '#layers/drive/server/utils/http'
import { driveFileResponse } from '#layers/drive/server/utils/nodes'

export default defineHandler(async event => driveFileResponse(await requireLinkAccess(event), uuidParam(event, 'nodeId')))
