import { mock } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import * as core from '../server/db/schema'
import * as drive from '../layers/drive/server/db/schema'

const migrations = join(import.meta.dir, '../server/db/migrations/postgresql')

/** An in-memory Postgres with every migration applied, standing in for `@nuxthub/db`. Call before importing server code. */
export async function useTestDb() {
	const client = new PGlite()
	for (const file of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort())
		await client.exec(readFileSync(join(migrations, file), 'utf8').replaceAll('--> statement-breakpoint', ''))
	const schema = { ...core, ...drive }
	const db = drizzle({ client, schema })
	mock.module('@nuxthub/db', () => ({ db, schema }))
	return { db, schema }
}

/** In-memory blob storage standing in for `useBlob()`. */
export function useTestBlob() {
	const files = new Map<string, Uint8Array>()
	const blob = {
		files,
		async put(pathname: string, data: Uint8Array) { files.set(pathname, data); return { pathname } },
		async get(pathname: string) { return files.has(pathname) ? new Blob([new Uint8Array(files.get(pathname)!)]) : null },
		async del(pathnames: string | string[]) { for (const p of [pathnames].flat()) files.delete(p) },
		async list({ prefix = '' }: { prefix?: string } = {}) {
			return { blobs: [...files.keys()].filter(k => k.startsWith(prefix)).map(pathname => ({ pathname })), hasMore: false }
		},
	}
	mock.module(join(import.meta.dir, '../layers/drive/server/utils/blob.ts'), () => ({ useBlob: () => blob }))
	return blob
}
