-- SP-112, SP-172: no attempt is held. A held attempt that carries a proposal is a sealed one, any other a
-- running one whose execution has ended: the next recovery pass settles the calls it left open, then
-- publishes the first and fails the second, which may be retried. It is not failed here, since its
-- operation has to be settled and closed with it.
-- Worker and API stop before this: code from before it writes and expects the state.
ALTER TABLE "story_attempt" DROP CONSTRAINT "story_attempt_state_check";--> statement-breakpoint
UPDATE "story_attempt" SET "state" = CASE WHEN "proposal" IS NULL THEN 'running' ELSE 'sealed' END WHERE "state" = 'held';--> statement-breakpoint
DROP INDEX "story_attempt_one_non_final_idx";--> statement-breakpoint
DROP INDEX "story_attempt_recovery_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "story_attempt_one_non_final_idx" ON "story_attempt" USING btree ("step_id") WHERE state in ('admitted', 'running', 'sealed');--> statement-breakpoint
CREATE INDEX "story_attempt_recovery_idx" ON "story_attempt" USING btree ("recovery_examined_at","id") WHERE state in ('admitted', 'running', 'sealed');--> statement-breakpoint
ALTER TABLE "story_attempt" ADD CONSTRAINT "story_attempt_state_check" CHECK (state in ('admitted', 'running', 'sealed', 'published', 'failed', 'fenced'));