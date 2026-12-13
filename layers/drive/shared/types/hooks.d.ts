import type * as Y from 'yjs'
import type { schema } from '@nuxthub/db'

type DriveNode = typeof schema.node.$inferSelect

declare module '@nuxt/schema' {
	interface NuxtServerHooks {
		/** A node's room opens with no saved state: the app owning the file fills `document` from the file. */
		'drive:room:seed': (payload: { node: DriveNode, document: Y.Doc }) => void | Promise<void>
		/** A node's room state was saved: the app owning the file writes the file from `document`. */
		'drive:room:stored': (payload: { node: DriveNode, document: Y.Doc }) => void | Promise<void>
		/** Grants, memberships or the tree changed in a workspace: open rooms there re-check access. */
		'drive:access:changed': (payload: { workspaceId: string }) => void | Promise<void>
		/** A comment thread on a node was created, changed or deleted: open rooms of the node tell their clients. */
		'drive:comments:changed': (payload: { workspaceId: string, nodeId: string, threadId: string }) => void | Promise<void>
	}
}

export {}
