ALTER TABLE "story_attempt" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
GRANT UPDATE ("started_at") ON TABLE "public"."story_attempt" TO "game_runtime";
