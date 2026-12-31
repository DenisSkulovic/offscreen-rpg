-- Each picture that was asked for by passage gets the offer 1 of its passage, without place, shape or
-- words, and that number (IL-40). What a server of the release before writes while this one rolls out
-- is left for the migration after it (IL-42), which repeats these statements.
DO $$
DECLARE
	passages integer;
	orphans text;
BEGIN
	SELECT count(*) INTO passages FROM (
		SELECT DISTINCT story_id, passage_number FROM "public"."story_illustration" WHERE offer_number IS NULL
	) AS unnumbered;
	-- More would hold the rows locked for long: they have to be done in bounded steps (IL-41).
	IF passages > 100000 THEN
		RAISE EXCEPTION 'pictures are to be moved in steps: % passages need an offer, at most 100000', passages;
	END IF;
	SELECT string_agg(i.id::text, ', ' ORDER BY i.id) INTO orphans
		FROM "public"."story_illustration" AS i
		WHERE NOT EXISTS (
			SELECT 1 FROM "public"."story_passage" AS p WHERE p.story_id = i.story_id AND p.number = i.passage_number
		);
	IF orphans IS NOT NULL THEN
		RAISE EXCEPTION 'illustrations of no published passage: %', orphans;
	END IF;
END
$$;--> statement-breakpoint
INSERT INTO "public"."story_illustration_offer" (story_id, passage_number, "number")
	SELECT DISTINCT story_id, passage_number, 1 FROM "public"."story_illustration" WHERE offer_number IS NULL
	ON CONFLICT DO NOTHING;--> statement-breakpoint
-- A picture that is ordered while these statements run can keep no number, whether its passage got an
-- offer above or not. The migration after this one numbers it (IL-42).
UPDATE "public"."story_illustration" AS i SET offer_number = 1
	WHERE i.offer_number IS NULL AND EXISTS (
		SELECT 1 FROM "public"."story_illustration_offer" AS o
			WHERE o.story_id = i.story_id AND o.passage_number = i.passage_number AND o."number" = 1
	);
