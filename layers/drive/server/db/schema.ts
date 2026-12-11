import { bigint, boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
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
