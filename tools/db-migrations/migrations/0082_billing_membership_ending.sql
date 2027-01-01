CREATE TABLE "billing_membership_ending" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"ordered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempted_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "billing_membership_ending_unfinished_key" ON "billing_membership_ending" USING btree ("user_id") WHERE finished_at IS NULL;