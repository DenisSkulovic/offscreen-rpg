-- Edited by hand: the generated order drops first, which locks story_member against reads for the
-- whole build. Built first, the new index blocks only writes, and the drop is short.
CREATE INDEX "story_member_user_id_can_read_created_at_story_id_idx" ON "story_member" USING btree ("user_id","can_read","created_at","story_id");--> statement-breakpoint
DROP INDEX "story_member_user_id_story_id_idx";
