import { defineHandler } from 'nuxt/server'
import { requireDriveUser } from '#layers/drive/server/utils/http'
import { listMyWorkspaces } from '#layers/drive/server/utils/workspaces'

export default defineHandler(async event => listMyWorkspaces(await requireDriveUser(event)))
