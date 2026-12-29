CREATE INDEX "billing_operation_user_id_idx" ON "billing_operation" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "billing_operation_stripe_object_id_idx" ON "billing_operation" USING btree ("stripe_object_id");--> statement-breakpoint
CREATE INDEX "billing_subscription_stripe_customer_id_idx" ON "billing_subscription" USING btree ("stripe_customer_id");--> statement-breakpoint
CREATE INDEX "story_illustration_story_id_passage_number_created_at_idx" ON "story_illustration" USING btree ("story_id","passage_number","created_at");--> statement-breakpoint
-- Moved last by hand: its exclusive lock on story_passage is then not held while the indexes build.
DROP INDEX "story_passage_story_id_number_desc_idx";