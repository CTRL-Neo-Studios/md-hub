CREATE TABLE "publication" (
	"nodeId" uuid PRIMARY KEY NOT NULL,
	"workspaceId" uuid NOT NULL,
	"versionId" uuid NOT NULL,
	"slug" text NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"publishedBy" text,
	"publishedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_nodeId_node_id_fk" FOREIGN KEY ("nodeId") REFERENCES "public"."node"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_workspaceId_workspace_id_fk" FOREIGN KEY ("workspaceId") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_versionId_node_version_id_fk" FOREIGN KEY ("versionId") REFERENCES "public"."node_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication" ADD CONSTRAINT "publication_publishedBy_user_id_fk" FOREIGN KEY ("publishedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "publication_workspaceId_slug_index" ON "publication" USING btree ("workspaceId","slug");