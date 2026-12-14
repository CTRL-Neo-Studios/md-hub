import { defineHandler } from 'nuxt/server'
import { requireSessionAccess, uuidParam } from '#layers/drive/server/utils/http'
import { revokeToken } from '#layers/drive/server/utils/tokens'

export default defineHandler(async (event) => {
	await revokeToken(await requireSessionAccess(event), uuidParam(event, 'tokenId'))
})
