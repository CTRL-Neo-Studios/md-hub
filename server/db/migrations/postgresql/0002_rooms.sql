CREATE TABLE "room_state" (
	"nodeId" uuid PRIMARY KEY NOT NULL,
	"state" "bytea" NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_state" ADD CONSTRAINT "room_state_nodeId_node_id_fk" FOREIGN KEY ("nodeId") REFERENCES "public"."node"("id") ON DELETE cascade ON UPDATE no action;