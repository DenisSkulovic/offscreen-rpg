-- Drops what nothing needs: a call's result digest, and the copy a queued image deletion held of its job's
-- number and route, which a drain now reads from the job. Every API and Worker process stops before this and
-- runs the new code after it: earlier code reads and writes these columns, and the new code cannot queue a
-- deletion while they are there. A queued deletion that differs from its job stops the migration, and nothing
-- is dropped, so no deletion loses the number it was queued with. The lock keeps one from being queued after
-- the check.
LOCK TABLE "model_image_job", "model_image_job_disposal" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
DO $$
DECLARE
  differing bigint;
BEGIN
  SELECT count(*) INTO differing
    FROM "model_image_job_disposal" d JOIN "model_image_job" j ON j."id" = d."id"
    WHERE j."request_id" IS DISTINCT FROM d."request_id" OR j."route" <> d."route";
  IF differing > 0 THEN
    RAISE EXCEPTION '0054: % queued deletions differ from their job', differing;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "model_call" DROP CONSTRAINT "model_call_result_digest_check";--> statement-breakpoint
ALTER TABLE "model_call" DROP COLUMN "result_digest";--> statement-breakpoint
ALTER TABLE "model_image_job_disposal" DROP COLUMN "request_id";--> statement-breakpoint
ALTER TABLE "model_image_job_disposal" DROP COLUMN "route";