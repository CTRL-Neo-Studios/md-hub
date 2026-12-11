import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { getDriveNode } from '#layers/drive/server/utils/nodes'

export default defineHandler(async event => getDriveNode(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
