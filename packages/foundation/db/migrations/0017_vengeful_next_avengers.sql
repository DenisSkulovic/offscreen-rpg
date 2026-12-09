ALTER TABLE "story_play_admission" ADD COLUMN "execution_mode" text;--> statement-breakpoint
DO $$
DECLARE
  r record;
  pinned text;
  transports text[];
  resolved text;
  intent_json jsonb;
  sel jsonb;
BEGIN
  FOR r IN
    SELECT id, story_id, purpose, intent
    FROM story_play_admission
    WHERE base_sequence = 0
  LOOP
    pinned := NULL;
    BEGIN
      intent_json := r.intent::jsonb;
      sel := intent_json -> 'selection';
      IF sel IS NOT NULL AND sel ? 'executionMode' THEN
        pinned := sel ->> 'executionMode';
      END IF;
    EXCEPTION
      WHEN others THEN
        pinned := NULL;
    END;

    IF pinned IS NOT NULL AND pinned NOT IN ('live', 'scripted') THEN
      RAISE EXCEPTION
        'story_play_admission execution_mode backfill refused: malformed explicit mode for admission %',
        r.id;
    END IF;

    SELECT coalesce(array_agg(DISTINCT ul.transport ORDER BY ul.transport), ARRAY[]::text[])
    INTO transports
    FROM story_play_attempt a
    JOIN story_play_admission adm ON adm.id = a.admission_id
    JOIN usage_operation uo ON uo.id = a.usage_operation_id
    JOIN usage_lane ul ON ul.id = uo.lane_id
    WHERE adm.story_id = r.story_id
      AND a.usage_operation_id IS NOT NULL;

    IF EXISTS (
      SELECT 1
      FROM unnest(transports) AS t(transport)
      WHERE t.transport NOT IN ('live', 'scripted')
    ) THEN
      RAISE EXCEPTION
        'story_play_admission execution_mode backfill refused: invalid lane transport for story %',
        r.story_id;
    END IF;

    IF array_length(transports, 1) > 1 THEN
      RAISE EXCEPTION
        'story_play_admission execution_mode backfill refused: contradictory funded transports for story %',
        r.story_id;
    END IF;

  IF pinned IS NOT NULL THEN
      IF array_length(transports, 1) = 1 AND transports[1] <> pinned THEN
        RAISE EXCEPTION
          'story_play_admission execution_mode backfill refused: explicit mode contradicts funded evidence for story %',
          r.story_id;
      END IF;
      resolved := pinned;
    ELSIF array_length(transports, 1) = 1 THEN
      resolved := transports[1];
    ELSIF r.purpose = 'prepared-opening' THEN
      resolved := 'scripted';
    ELSE
      RAISE EXCEPTION
        'story_play_admission execution_mode backfill refused: ambiguous root for story %',
        r.story_id;
    END IF;

    UPDATE story_play_admission
    SET execution_mode = resolved
    WHERE id = r.id;
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_execution_mode_values_check" CHECK (execution_mode is null or execution_mode in ('live', 'scripted'));--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_execution_mode_root_check" CHECK ((base_sequence = 0) = (execution_mode is not null));