ALTER TABLE "story_play_admission" ADD COLUMN "execution_mode" text;--> statement-breakpoint
DO $$
DECLARE
  r record;
  pinned text;
  funded text[];
  resolved text;
BEGIN
  FOR r IN
    SELECT id, story_id, purpose, intent::jsonb -> 'selection' AS selection
    FROM story_play_admission
    WHERE base_sequence = 0
  LOOP
    -- An unparseable intent fails the cast and aborts the migration.
    pinned := NULL;
    IF r.selection ? 'executionMode' THEN
      IF jsonb_typeof(r.selection -> 'executionMode') <> 'string'
         OR r.selection ->> 'executionMode' NOT IN ('live', 'scripted') THEN
        RAISE EXCEPTION
          'story_play_admission execution_mode backfill refused: malformed explicit mode for admission %',
          r.id;
      END IF;
      pinned := r.selection ->> 'executionMode';
    END IF;

    SELECT coalesce(array_agg(DISTINCT ul.transport), ARRAY[]::text[])
    INTO funded
    FROM story_play_attempt a
    JOIN story_play_admission adm ON adm.id = a.admission_id
    JOIN usage_operation uo ON uo.id = a.usage_operation_id
    JOIN usage_lane ul ON ul.id = uo.lane_id
    WHERE adm.story_id = r.story_id;

    IF cardinality(funded) > 1 THEN
      RAISE EXCEPTION
        'story_play_admission execution_mode backfill refused: contradictory funded transports for story %',
        r.story_id;
    END IF;
    IF pinned IS NOT NULL AND cardinality(funded) = 1 AND funded[1] <> pinned THEN
      RAISE EXCEPTION
        'story_play_admission execution_mode backfill refused: explicit mode contradicts funded evidence for story %',
        r.story_id;
    END IF;

    resolved := coalesce(pinned, funded[1]);
    IF resolved IS NULL THEN
      IF r.purpose <> 'prepared-opening' THEN
        RAISE EXCEPTION
          'story_play_admission execution_mode backfill refused: ambiguous root for story %',
          r.story_id;
      END IF;
      resolved := 'scripted';
    END IF;

    UPDATE story_play_admission SET execution_mode = resolved WHERE id = r.id;
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_execution_mode_values_check" CHECK (execution_mode is null or execution_mode in ('live', 'scripted'));--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_execution_mode_root_check" CHECK ((base_sequence = 0) = (execution_mode is not null));