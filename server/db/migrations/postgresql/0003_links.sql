CREATE TABLE "link_share" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nodeId" uuid NOT NULL,
	"tokenHash" text NOT NULL,
	"role" text NOT NULL,
	"expiresAt" timestamp with time zone,
	"createdBy" text,
	"revokedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_share_tokenHash_unique" UNIQUE("tokenHash")
);
--> statement-breakpoint
ALTER TABLE "link_share" ADD CONSTRAINT "link_share_nodeId_node_id_fk" FOREIGN KEY ("nodeId") REFERENCES "public"."node"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_share" ADD CONSTRAINT "link_share_createdBy_user_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "link_share_nodeId_index" ON "link_share" USING btree ("nodeId");