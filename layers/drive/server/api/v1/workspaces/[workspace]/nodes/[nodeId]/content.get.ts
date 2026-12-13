import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { driveFileResponse } from '#layers/drive/server/utils/nodes'

export default defineHandler(async event => driveFileResponse(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
