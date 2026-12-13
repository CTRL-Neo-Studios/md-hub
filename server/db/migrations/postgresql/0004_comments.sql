CREATE TABLE "comment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"threadId" uuid NOT NULL,
	"authorKind" text NOT NULL,
	"authorId" text NOT NULL,
	"authorName" text NOT NULL,
	"body" text NOT NULL,
	"editedAt" timestamp with time zone,
	"deletedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comment_thread" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nodeId" uuid NOT NULL,
	"anchor" jsonb NOT NULL,
	"quote" text NOT NULL,
	"authorKind" text NOT NULL,
	"authorId" text NOT NULL,
	"authorName" text NOT NULL,
	"resolvedAt" timestamp with time zone,
	"resolvedBy" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_threadId_comment_thread_id_fk" FOREIGN KEY ("threadId") REFERENCES "public"."comment_thread"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment_thread" ADD CONSTRAINT "comment_thread_nodeId_node_id_fk" FOREIGN KEY ("nodeId") REFERENCES "public"."node"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comment_threadId_index" ON "comment" USING btree ("threadId");--> statement-breakpoint
CREATE INDEX "comment_thread_nodeId_index" ON "comment_thread" USING btree ("nodeId");