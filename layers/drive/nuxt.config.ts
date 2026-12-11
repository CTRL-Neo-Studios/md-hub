// Drive: workspaces, folders, files, sharing, rooms. Knows nothing about Markdown (plans/README.md, invariant 1).
export default defineNuxtConfig({
	runtimeConfig: {
		// Env `NUXT_S3_*`. Without a bucket, files go to `.data/blob` on local disk.
		s3: {
			accessKeyId: '',
			secretAccessKey: '',
			bucket: '',
			region: 'auto',
			endpoint: '',
		},
	},
})
