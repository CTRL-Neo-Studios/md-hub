// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
	modules: [
		'@nuxt/eslint',
		'@nuxt/ui',
		'@type32/nuxt-ui-extras',
		'@nuxt/image',
		'@nuxtjs/i18n',
		'nuxt-auth-utils',
		'nuxt-authorization',
		'@type32/nuxt-cs-utils',
		// A built server reads DATABASE_URL when it starts (server/plugins/migrations.ts then migrates). Left alone, NuxtHub
		// picks PGlite for a build without DATABASE_URL and writes the URL into the output for a build with one.
		// Dev and `nuxt prepare` (which `nuxt db` runs) keep NuxtHub's choice: PGlite unless DATABASE_URL is set.
		(_options, nuxt) => {
			const hub = nuxt.options.hub
			if (nuxt.options.dev || nuxt.options._prepare || !hub) return
			hub.db = { ...(typeof hub.db === 'object' ? hub.db : {}), dialect: 'postgresql', driver: 'postgres-js', connection: { url: '' } }
		},
		'@nuxthub/core',
		'@vueuse/nuxt',
		'nuxt-security',
		'motion-v/nuxt'
	],

	devtools: {
		enabled: true
	},

	vite: {
		optimizeDeps: {
			include: [
				'zod',
				'@internationalized/date',
			]
		},
	},

	hub: {
		db: {
			dialect: 'postgresql',
			applyMigrationsDuringBuild: false,
			applyMigrationsDuringDev: false,
		},
		// Blob storage lives in layers/drive (`useBlob`): NuxtHub's would write S3 keys into the build output.
		blob: false,
	},

	css: ['~/assets/css/main.css'],

	security: {
		headers: {
			contentSecurityPolicy: {
				'img-src': ["'self'", 'data:', 'https:', 'blob:'],
			},
			crossOriginEmbedderPolicy: false, // TODO: Find a better solution than disabling this security measure.
		},
		rateLimiter: {
			interval: 100000,
			// API calls made while rendering a page on the server have no client address, so they would all share one
			// bucket across every visitor. The page request that caused them is counted under the visitor's own address.
			whiteList: [''],
		}
	},

	image: {
		domains: [],
		provider: 'none', // or configure ipx with a custom fetchAdapter
	},

	runtimeConfig: {
		oauth: {
			oidc: {
				clientId: '',
				clientSecret: '',
				openidConfig: '',
				redirectURL: '',
			},
			github: {
				clientId: '',
				clientSecret: '',
				redirectURL: '',
			},
		},
		public: {
			siteName: '',
			siteUrl: '',
			oidcProviderName: 'single sign-on',
		},
	},

	typescript: {
		// The server runs on Node or Bun (one long-lived process), so it may use Node APIs.
		serverTsConfig: { compilerOptions: { types: ['node'] } },
	},

	compatibilityDate: '2026-06-05',
})
