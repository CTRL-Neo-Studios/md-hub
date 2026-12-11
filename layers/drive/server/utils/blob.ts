import { createBlobStorage, type BlobStorage } from '@nuxthub/core/blob'
import { createDriver as s3Driver } from '@nuxthub/core/blob/drivers/s3'
import { createDriver as fsDriver } from '@nuxthub/core/blob/drivers/fs'

let storage: BlobStorage | undefined

/** File storage, configured when the server starts rather than when it is built. */
export function useBlob(): BlobStorage {
	if (storage) return storage
	const { s3 } = useRuntimeConfig()
	storage = createBlobStorage(s3.bucket
		? s3Driver({ ...s3, endpoint: s3.endpoint || undefined })
		: fsDriver({ dir: '.data/blob' }))
	return storage
}
