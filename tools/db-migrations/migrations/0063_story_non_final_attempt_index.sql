-- Renamed and dropped last by hand: the old index holds the rule while the new one builds, and the
-- exclusive lock that a drop takes on story_attempt is then not held during the build.
ALTER INDEX "story_attempt_one_non_final_idx" RENAME TO "story_attempt_one_non_final_old_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "story_attempt_one_non_final_idx" ON "story_attempt" USING btree ("story_id","step_id") WHERE state in ('admitted', 'running', 'sealed');--> statement-breakpoint
DROP INDEX "story_attempt_one_non_final_old_idx";
