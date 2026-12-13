import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { getPublication } from '#layers/drive/server/utils/publications'

// The note's published page, or null.
export default defineHandler(async event => getPublication(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
