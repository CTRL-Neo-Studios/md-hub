import { bigint, boolean, customType, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { user } from "../../../../server/db/schema";
import type { WorkspaceLimits, WorkspacePolicies } from "../../shared/utils/drive";

const timestamps = {
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
	updatedAt: timestamp({ withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
}

export const workspace = pgTable("workspace", {
	id: uuid().primaryKey().defaultRandom(),
	slug: text().notNull().unique(),
	name: text().notNull(),
	personal: boolean().notNull().default(false),
	policies: jsonb().$type<WorkspacePolicies>().notNull().default({}),
	limits: jsonb().$type<WorkspaceLimits>().notNull().default({}),
	storageBytes: bigint({ mode: "number" }).notNull().default(0),
	...timestamps,
});

export const membership = pgTable("membership", {
	workspaceId: uuid().notNull().references(() => workspace.id, { onDelete: "cascade" }),
	userId: text().notNull().references(() => user.id, { onDelete: "cascade", onUpdate: "cascade" }),
	role: text({ enum: ["owner", "admin", "member", "guest"] }).notNull(),
	...timestamps,
}, t => [
	primaryKey({ columns: [t.workspaceId, t.userId] }),
	index().on(t.userId),
]);

/** An invitation for an email with no account yet; claimed at sign-in when the provider has verified that email. */
export const invite = pgTable("invite", {
	id: uuid().primaryKey().defaultRandom(),
	workspaceId: uuid().notNull().references(() => workspace.id, { onDelete: "cascade" }),
	email: text().notNull(),
	role: text({ enum: ["owner", "admin", "member", "guest"] }).notNull(),
	invitedBy: text().references(() => user.id, { onDelete: "set null", onUpdate: "cascade" }),
	...timestamps,
}, t => [
	uniqueIndex().on(t.workspaceId, t.email),
	index().on(t.email),
]);

export const node = pgTable("node", {
	id: uuid().primaryKey().defaultRandom(),
	workspaceId: uuid().notNull().references(() => workspace.id, { onDelete: "cascade" }),
	parentId: uuid().references((): AnyPgColumn => node.id, { onDelete: "cascade" }),
	kind: text({ enum: ["folder", "file"] }).notNull(),
	name: text().notNull(),
	mimeType: text(),
	size: bigint({ mode: "number" }).notNull().default(0),
	createdBy: text().references(() => user.id, { onDelete: "set null", onUpdate: "cascade" }),
	trashedAt: timestamp({ withTimezone: true }),
	...timestamps,
}, t => [
	// A name is unique among the untrashed children of one folder (and of the workspace root).
	uniqueIndex("node_name_in_folder").on(t.parentId, t.name).where(sql`"trashedAt" is null and "parentId" is not null`),
	uniqueIndex("node_name_in_root").on(t.workspaceId, t.name).where(sql`"trashedAt" is null and "parentId" is null`),
	index().on(t.workspaceId, t.parentId),
]);

export const grant = pgTable("grant", {
	id: uuid().primaryKey().defaultRandom(),
	nodeId: uuid().notNull().references(() => node.id, { onDelete: "cascade" }),
	subjectType: text({ enum: ["member", "all_members"] }).notNull(),
	userId: text().references(() => user.id, { onDelete: "cascade", onUpdate: "cascade" }),
	role: text({ enum: ["viewer", "commenter", "editor", "owner"] }).notNull(),
	createdBy: text().references(() => user.id, { onDelete: "set null", onUpdate: "cascade" }),
	...timestamps,
}, t => [
	uniqueIndex("grant_member").on(t.nodeId, t.userId).where(sql`"subjectType" = 'member'`),
	uniqueIndex("grant_all_members").on(t.nodeId).where(sql`"subjectType" = 'all_members'`),
	index().on(t.userId),
]);

/** "Anyone with the link": the link's role on its node and everything below it. Only a hash of the token is kept. */
export const linkShare = pgTable("link_share", {
	id: uuid().primaryKey().defaultRandom(),
	nodeId: uuid().notNull().references(() => node.id, { onDelete: "cascade" }),
	tokenHash: text().notNull().unique(),
	role: text({ enum: ["viewer", "commenter", "editor"] }).notNull(),
	expiresAt: timestamp({ withTimezone: true }),
	createdBy: text().references(() => user.id, { onDelete: "set null", onUpdate: "cascade" }),
	revokedAt: timestamp({ withTimezone: true }),
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, t => [
	index().on(t.nodeId),
]);

/** Who wrote a comment: an account, or a visitor without one (their id and name come from their session). */
const author = {
	authorKind: text({ enum: ["user", "guest"] }).notNull(),
	authorId: text().notNull(),
	authorName: text().notNull(),
}

/** A comment thread on a node. `anchor` is the app's own JSON (for notes: two Yjs relative positions). */
export const commentThread = pgTable("comment_thread", {
	id: uuid().primaryKey().defaultRandom(),
	nodeId: uuid().notNull().references(() => node.id, { onDelete: "cascade" }),
	anchor: jsonb().notNull(),
	/** The anchored text when the thread was started, shown once that text is gone. */
	quote: text().notNull(),
	...author,
	resolvedAt: timestamp({ withTimezone: true }),
	/** Display name of whoever resolved it. */
	resolvedBy: text(),
	...timestamps,
}, t => [
	index().on(t.nodeId),
]);

export const comment = pgTable("comment", {
	id: uuid().primaryKey().defaultRandom(),
	threadId: uuid().notNull().references(() => commentThread.id, { onDelete: "cascade" }),
	...author,
	body: text().notNull(),
	editedAt: timestamp({ withTimezone: true }),
	deletedAt: timestamp({ withTimezone: true }),
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, t => [
	index().on(t.threadId),
]);

/** A saved copy of a file's content, at `ws/<workspaceId>/v/<nodeId>/<versionId>`. The bytes are the app's. */
export const nodeVersion = pgTable("node_version", {
	id: uuid().primaryKey().defaultRandom(),
	nodeId: uuid().notNull().references(() => node.id, { onDelete: "cascade" }),
	kind: text({ enum: ["auto", "named", "restore", "publish"] }).notNull(),
	label: text(),
	size: bigint({ mode: "number" }).notNull(),
	/** sha256 of the bytes, hex. */
	contentHash: text().notNull(),
	// Unknown for an automatic version saved after the last writer left.
	authorKind: text({ enum: ["user", "guest"] }),
	authorId: text(),
	authorName: text(),
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, t => [
	index().on(t.nodeId, t.createdAt),
]);

/** A file published as a public page at `/p/<workspace slug>/<slug>`, pinned to a `publish` version until republished. */
export const publication = pgTable("publication", {
	nodeId: uuid().primaryKey().references(() => node.id, { onDelete: "cascade" }),
	workspaceId: uuid().notNull().references(() => workspace.id, { onDelete: "cascade" }),
	versionId: uuid().notNull().references(() => nodeVersion.id),
	slug: text().notNull(),
	/** Files the pinned content shows, the only ones served from the page: `{ id, name }`, worked out when publishing. */
	attachments: jsonb().$type<{ id: string, name: string }[]>().notNull().default([]),
	publishedBy: text().references(() => user.id, { onDelete: "set null", onUpdate: "cascade" }),
	publishedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, t => [
	uniqueIndex().on(t.workspaceId, t.slug),
]);

/**
 * A member's API token for one workspace (`Authorization: Bearer …`). It acts as the member, never above `maxRole`,
 * and only on `nodeId` and below when set. Only the hash of the secret is kept.
 */
export const apiToken = pgTable("api_token", {
	id: uuid().primaryKey().defaultRandom(),
	userId: text().notNull().references(() => user.id, { onDelete: "cascade", onUpdate: "cascade" }),
	workspaceId: uuid().notNull().references(() => workspace.id, { onDelete: "cascade" }),
	name: text().notNull(),
	tokenHash: text().notNull().unique(),
	maxRole: text({ enum: ["viewer", "commenter", "editor", "owner"] }).notNull(),
	nodeId: uuid().references(() => node.id, { onDelete: "cascade" }),
	expiresAt: timestamp({ withTimezone: true }),
	lastUsedAt: timestamp({ withTimezone: true }),
	revokedAt: timestamp({ withTimezone: true }),
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
}, t => [
	index().on(t.userId, t.workspaceId),
]);

const bytea = customType<{ data: Uint8Array, driverData: Uint8Array }>({ dataType: () => "bytea" });

/**
 * The Yjs state of a node's room, rewritten whole on each save.
 * shortcut: full-state rewrite per save; switch to an update log if notes reach megabytes.
 */
export const roomState = pgTable("room_state", {
	nodeId: uuid().primaryKey().references(() => node.id, { onDelete: "cascade" }),
	state: bytea().notNull(),
	updatedAt: timestamp({ withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const workspaceRelations = relations(workspace, ({ many }) => ({
	memberships: many(membership),
	nodes: many(node),
}));

export const membershipRelations = relations(membership, ({ one }) => ({
	workspace: one(workspace, { fields: [membership.workspaceId], references: [workspace.id] }),
	user: one(user, { fields: [membership.userId], references: [user.id] }),
}));

export const nodeRelations = relations(node, ({ one, many }) => ({
	workspace: one(workspace, { fields: [node.workspaceId], references: [workspace.id] }),
	grants: many(grant),
}));

export const grantRelations = relations(grant, ({ one }) => ({
	node: one(node, { fields: [grant.nodeId], references: [node.id] }),
	user: one(user, { fields: [grant.userId], references: [user.id] }),
}));
