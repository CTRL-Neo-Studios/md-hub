import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { listLinks } from '#layers/drive/server/utils/sharing'

export default defineHandler(async event => listLinks(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
