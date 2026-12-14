import { defineHandler } from 'nuxt/server'
import { requireDriveAccess, uuidParam } from '#layers/drive/server/utils/http'
import { readNote } from '#layers/md/server/utils/edits'

// The note's clean Markdown and its revision, for programs (an API token) as for members.
export default defineHandler(async event => readNote(await requireDriveAccess(event), uuidParam(event, 'nodeId')))
