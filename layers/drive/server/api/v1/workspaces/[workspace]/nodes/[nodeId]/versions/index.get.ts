import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { listVersions } from '#layers/drive/server/utils/versions'

// Versions are for members only: a share link must not show text removed before the note was shared.
export default defineHandler(async event => listVersions(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
