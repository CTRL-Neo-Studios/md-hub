import { defineHandler } from 'nuxt/server'
import { requireDriveAccess } from '#layers/drive/server/utils/http'
import { listMembers } from '#layers/drive/server/utils/workspaces'

export default defineHandler(async event => listMembers(await requireDriveAccess(event)))
