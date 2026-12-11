import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { listGrants } from '#layers/drive/server/utils/sharing'

export default defineHandler(async event => listGrants(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
