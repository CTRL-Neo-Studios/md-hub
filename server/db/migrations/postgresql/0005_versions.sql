CREATE TABLE "node_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nodeId" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text,
	"size" bigint NOT NULL,
	"contentHash" text NOT NULL,
	"authorKind" text,
	"authorId" text,
	"authorName" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "node_version" ADD CONSTRAINT "node_version_nodeId_node_id_fk" FOREIGN KEY ("nodeId") REFERENCES "public"."node"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "node_version_nodeId_createdAt_index" ON "node_version" USING btree ("nodeId","createdAt");