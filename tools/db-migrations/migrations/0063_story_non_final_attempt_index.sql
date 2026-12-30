DROP INDEX "story_attempt_one_non_final_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "story_attempt_one_non_final_idx" ON "story_attempt" USING btree ("story_id","step_id") WHERE state in ('admitted', 'running', 'sealed');
