CREATE TABLE "model_image_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operation_id" uuid NOT NULL,
	"consumer" text NOT NULL,
	"subject" text NOT NULL,
	"route" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"submission" text DEFAULT 'unsent' NOT NULL,
	"failure" text,
	"request_id" text,
	"deadline" timestamp with time zone NOT NULL,
	"content_type" text,
	"width" integer,
	"height" integer,
	"byte_size" bigint,
	"image_sha256" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_image_job_operation_id_key" UNIQUE("operation_id"),
	CONSTRAINT "model_image_job_state_check" CHECK (state in ('pending','delivered','failed')),
	CONSTRAINT "model_image_job_submission_check" CHECK (submission in ('unsent','sending','accepted','not_sent','unknown')),
	CONSTRAINT "model_image_job_failure_check" CHECK (failure is null or failure in ('no_generator','not_reserved','not_authorized','gone','stopped','no_attempt','submission_unknown','not_sent','prompt_unavailable','deadline','job_lost','no_job','provider_failed','result_expired','result_unavailable','image_flagged','image_invalid','image_refused','image_expired','image_unavailable','stored_image_differs','delivery_blocked','not_settled')),
	CONSTRAINT "model_image_job_image_sha256_check" CHECK (image_sha256 is null or image_sha256 ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "model_image_job_delivered_check" CHECK (state <> 'delivered' or (content_type is not null and width is not null and height is not null and byte_size is not null and image_sha256 is not null))
);
--> statement-breakpoint
CREATE TABLE "model_image_job_disposal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"route" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "story_illustration_disposal" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "story_illustration_disposal" CASCADE;--> statement-breakpoint
ALTER TABLE "story_illustration" DROP CONSTRAINT "story_illustration_submission_check";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP CONSTRAINT "story_illustration_image_sha256_check";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP CONSTRAINT "story_illustration_shown_check";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP CONSTRAINT "story_illustration_operation_id_fkey";
--> statement-breakpoint
DROP INDEX "story_illustration_operation_id_idx";--> statement-breakpoint
ALTER TABLE "story_illustration" ADD COLUMN "job_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "model_image_job" ADD CONSTRAINT "model_image_job_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "public"."usage_operation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_image_job_disposal" ADD CONSTRAINT "model_image_job_disposal_id_fkey" FOREIGN KEY ("id") REFERENCES "public"."model_image_job"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "model_image_job_pending_idx" ON "model_image_job" USING btree ("created_at") WHERE state = 'pending';--> statement-breakpoint
CREATE INDEX "model_image_job_disposal_order_idx" ON "model_image_job_disposal" USING btree (coalesce("attempted_at", "created_at"),"id");--> statement-breakpoint
ALTER TABLE "story_illustration" ADD CONSTRAINT "story_illustration_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "public"."model_image_job"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "story_illustration_job_id_idx" ON "story_illustration" USING btree ("job_id");--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "operation_id";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "submission";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "request_id";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "object_key";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "content_type";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "width";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "height";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "byte_size";--> statement-breakpoint
ALTER TABLE "story_illustration" DROP COLUMN "image_sha256";