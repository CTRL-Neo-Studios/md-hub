// Drive: workspaces, folders, files, sharing, rooms. Knows nothing about Markdown (plans/README.md, invariant 1).
export default defineNuxtConfig({
	runtimeConfig: {
		drive: {
			// Env `NUXT_DRIVE_PERSONAL_WORKSPACES=false` for single-company installs: no "my files" workspace at first sign-in.
			personalWorkspaces: true,
		},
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
