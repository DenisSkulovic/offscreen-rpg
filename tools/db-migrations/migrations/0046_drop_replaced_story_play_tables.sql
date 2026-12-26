-- Drops the Story Play tables that migration 0022 replaced. Migration 0023 was to do this and holds only its
-- comment. No code reads or writes them. A row in one of them stops the migration, and nothing is dropped.
DO $$
DECLARE
  replaced text;
  found boolean;
BEGIN
  FOREACH replaced IN ARRAY ARRAY[
    'story_diagnostic_access',
    'story_diagnostic_designation',
    'story_play_admission',
    'story_play_attempt',
    'story_play_command',
    'story_play_content',
    'story_play_step',
    'story_play_tool_effect',
    'story_play_working_revision',
    'story_publication',
    'story_publication_at_hand',
    'story_publication_document',
    'story_retained_draft',
    'working_file',
    'working_receipt',
    'working_set'
  ] LOOP
    EXECUTE format('LOCK TABLE %I IN ACCESS EXCLUSIVE MODE', replaced);
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I)', replaced) INTO found;
    IF found THEN
      RAISE EXCEPTION '0046: % holds rows', replaced;
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
-- One statement, so the foreign keys among them need no order; one from any other table refuses it.
DROP TABLE "story_diagnostic_access", "story_diagnostic_designation", "story_play_admission", "story_play_attempt", "story_play_command", "story_play_content", "story_play_step", "story_play_tool_effect", "story_play_working_revision", "story_publication", "story_publication_at_hand", "story_publication_document", "story_retained_draft", "working_file", "working_receipt", "working_set";
