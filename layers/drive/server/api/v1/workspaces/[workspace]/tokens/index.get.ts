import { defineHandler } from 'nuxt/server'
import { requireSessionAccess } from '#layers/drive/server/utils/http'
import { listTokens } from '#layers/drive/server/utils/tokens'

// Signed-in members only: a token does not see or make tokens.
export default defineHandler(async event => listTokens(await requireSessionAccess(event)))
