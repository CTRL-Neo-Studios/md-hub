import type * as Y from 'yjs'
import type { schema } from '@nuxthub/db'
import type { Author } from '../utils/drive'

type DriveNode = typeof schema.node.$inferSelect

declare module '@nuxt/schema' {
	interface NuxtServerHooks {
		/** A node's room opens with no saved state: the app owning the file fills `document` from the file. */
		'drive:room:seed': (payload: { node: DriveNode, document: Y.Doc }) => void | Promise<void>
		/** A node's room state was saved: the app owning the file writes the file from `document`. `author` made the last change. */
		'drive:room:stored': (payload: { node: DriveNode, document: Y.Doc, author: Author | null }) => void | Promise<void>
		/** The app sets `content.data` to the file's bytes as `document` holds them (what a version keeps). */
		'drive:room:content': (payload: { node: DriveNode, document: Y.Doc, content: { data?: Uint8Array } }) => void | Promise<void>
		/** The app makes `document` hold `data` (bytes from `drive:room:content`), as one change. */
		'drive:room:restore': (payload: { node: DriveNode, document: Y.Doc, data: Uint8Array }) => void | Promise<void>
		/**
		 * A commenter sent `update` to the node's room: the app sets `result.error` to why it is refused, or to null to apply it.
		 * Left as it is, the update is refused. `clientIds` are the Yjs client ids the connection owns.
		 */
		'drive:room:check': (payload: { node: DriveNode, document: Y.Doc, update: Uint8Array, author: Author, clientIds: Set<number>, result: { error: string | null } }) => void | Promise<void>
		/** A node's versions changed: open rooms of the node tell their clients. */
		'drive:versions:changed': (payload: { workspaceId: string, nodeId: string }) => void | Promise<void>
		/** Grants, memberships or the tree changed in a workspace: open rooms there re-check access. */
		'drive:access:changed': (payload: { workspaceId: string }) => void | Promise<void>
		/** A comment thread on a node was created, changed or deleted: open rooms of the node tell their clients. */
		'drive:comments:changed': (payload: { workspaceId: string, nodeId: string, threadId: string }) => void | Promise<void>
	}
}

export {}
