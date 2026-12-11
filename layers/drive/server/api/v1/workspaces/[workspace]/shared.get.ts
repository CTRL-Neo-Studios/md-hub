import { defineHandler } from 'nuxt/server'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { listDriveShared } from '#layers/drive/server/utils/nodes'

export default defineHandler(async event => listDriveShared(await requireDriveAccess(event)))
