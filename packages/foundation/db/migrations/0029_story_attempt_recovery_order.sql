DROP INDEX "story_attempt_recovery_idx";--> statement-breakpoint
ALTER TABLE "story_attempt" ADD COLUMN "recovery_examined_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "story_attempt_recovery_idx" ON "story_attempt" USING btree ("recovery_examined_at","id") WHERE state in ('admitted', 'running', 'sealed', 'held');--> statement-breakpoint
GRANT UPDATE ("recovery_examined_at") ON TABLE "public"."story_attempt" TO "game_runtime";
