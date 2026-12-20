CREATE TABLE "story_illustration" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"passage_number" integer NOT NULL,
	"actor_id" text NOT NULL,
	"operation_id" uuid NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"failure" text,
	"submission" text DEFAULT 'unsent' NOT NULL,
	"request_id" text,
	"prompt_sha256" text,
	"object_key" text,
	"content_type" text,
	"width" integer,
	"height" integer,
	"byte_size" bigint,
	"image_sha256" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_illustration_state_check" CHECK (state in ('pending', 'shown', 'failed')),
	CONSTRAINT "story_illustration_submission_check" CHECK (submission in ('unsent', 'sending', 'accepted', 'not_sent', 'unknown')),
	CONSTRAINT "story_illustration_prompt_sha256_check" CHECK (prompt_sha256 is null or prompt_sha256 ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_illustration_image_sha256_check" CHECK (image_sha256 is null or image_sha256 ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_illustration_shown_check" CHECK (state <> 'shown' or (object_key is not null and content_type is not null and width is not null and height is not null and byte_size is not null and image_sha256 is not null))
);
--> statement-breakpoint
ALTER TABLE "story_illustration" ADD CONSTRAINT "story_illustration_story_id_passage_number_fkey" FOREIGN KEY ("story_id","passage_number") REFERENCES "public"."story_passage"("story_id","number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_illustration" ADD CONSTRAINT "story_illustration_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "public"."usage_operation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "story_illustration_operation_id_idx" ON "story_illustration" USING btree ("operation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "story_illustration_live_passage_idx" ON "story_illustration" USING btree ("story_id","passage_number") WHERE state <> 'failed';