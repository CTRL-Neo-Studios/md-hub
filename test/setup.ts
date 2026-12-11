import { mock } from 'bun:test'
import * as runtime from '@type32/nuxt-cs-utils/runtime'

// Aliases that Nuxt defines and bun does not know.
mock.module('#nuxt-cs-utils', () => runtime)
