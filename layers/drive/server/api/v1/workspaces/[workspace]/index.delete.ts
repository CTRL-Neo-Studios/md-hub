import { defineHandler } from 'nuxt/server'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { deleteWorkspace } from '#layers/drive/server/utils/workspaces'

export default defineHandler(async event => deleteWorkspace(await requireDriveAccess(event)))
