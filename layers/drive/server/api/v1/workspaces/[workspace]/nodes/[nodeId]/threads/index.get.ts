import { defineHandler } from 'nuxt/server'
import { requireCaller, uuidParam } from '#layers/drive/server/utils/http'
import { listThreads } from '#layers/drive/server/utils/comments'

export default defineHandler(async event => listThreads(await requireCaller(event), uuidParam(event, 'nodeId')))
