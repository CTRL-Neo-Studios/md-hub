import { defineHandler } from 'nuxt/server'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { listDriveTrash } from '#layers/drive/server/utils/nodes'

export default defineHandler(async event => listDriveTrash(await requireDriveAccess(event)))
