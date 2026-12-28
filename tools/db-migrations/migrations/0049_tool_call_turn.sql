-- SP-205: a tool call is recorded under an agent's turn, in names that hold no word of a story, so that the
-- record can later move to Agents. Every API and Worker process stops before this: earlier code reads and
-- writes the old table name, and admits attempts without a turn.
-- Written by hand: the generator drops and creates the table, which would lose every stored call, and it
-- fails when asked to rename the table and its columns together.
CREATE TABLE "agent_turn" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope_id" uuid NOT NULL,
	CONSTRAINT "agent_turn_scope_id_id_key" UNIQUE("scope_id","id")
);
--> statement-breakpoint
-- A turn's row never changes and is never removed by the runtime role.
REVOKE UPDATE, DELETE ON TABLE "public"."agent_turn" FROM "game_runtime";--> statement-breakpoint
-- Each attempt's turn has the attempt's id and its story as its scope.
INSERT INTO
  "agent_turn" ("id", "scope_id")
SELECT
  "id",
  "story_id"
FROM
  "story_attempt";--> statement-breakpoint
-- The table is renamed in place: its rows, its runtime rights, the order of its calls and the workspace
-- revisions' foreign key to it stay.
ALTER TABLE "story_tool_call" RENAME TO "agent_tool_call";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME COLUMN "story_id" TO "scope_id";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME COLUMN "attempt_id" TO "turn_id";--> statement-breakpoint
ALTER SEQUENCE "story_tool_call_sequence_seq" RENAME TO "agent_tool_call_sequence_seq";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_pkey" TO "agent_tool_call_pkey";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_story_id_result_text_id_fkey" TO "agent_tool_call_scope_id_result_text_id_fkey";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_input_digest_check" TO "agent_tool_call_input_digest_check";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_state_check" TO "agent_tool_call_state_check";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_tool_check" TO "agent_tool_call_tool_check";--> statement-breakpoint
-- PostgreSQL 18 names the NOT NULL constraints and keeps those names through a rename.
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_story_id_not_null" TO "agent_tool_call_scope_id_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_attempt_id_not_null" TO "agent_tool_call_turn_id_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_effect_key_not_null" TO "agent_tool_call_effect_key_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_tool_not_null" TO "agent_tool_call_tool_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_input_digest_not_null" TO "agent_tool_call_input_digest_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_state_not_null" TO "agent_tool_call_state_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_created_at_not_null" TO "agent_tool_call_created_at_not_null";--> statement-breakpoint
ALTER TABLE "agent_tool_call" RENAME CONSTRAINT "story_tool_call_sequence_not_null" TO "agent_tool_call_sequence_not_null";--> statement-breakpoint
-- A call now belongs to a turn of its scope; the attempt points at that turn, so a call of another story is
-- still refused.
ALTER TABLE "agent_tool_call" DROP CONSTRAINT "story_tool_call_story_id_attempt_id_fkey";--> statement-breakpoint
ALTER TABLE "agent_tool_call" ADD CONSTRAINT "agent_tool_call_scope_id_turn_id_fkey" FOREIGN KEY ("scope_id","turn_id") REFERENCES "public"."agent_turn"("scope_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_attempt" ADD CONSTRAINT "story_attempt_story_id_id_fkey" FOREIGN KEY ("story_id","id") REFERENCES "public"."agent_turn"("scope_id","id") ON DELETE restrict ON UPDATE no action;
