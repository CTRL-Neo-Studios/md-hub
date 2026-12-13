import { defineHandler } from 'nuxt/server'
import { requireLinkAccess, uuidParam } from '#layers/drive/server/utils/http'
import { getDriveNode } from '#layers/drive/server/utils/nodes'

export default defineHandler(async event => getDriveNode(await requireLinkAccess(event), uuidParam(event, 'nodeId')))
