ALTER TABLE "usage_admin_action" DROP CONSTRAINT "usage_admin_action_policy_fk";--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ADD COLUMN "lane_id" uuid;--> statement-breakpoint
DO $$
DECLARE
  r record;
  lanes uuid[];
BEGIN
  FOR r IN SELECT scope_kind, scope_key, revision FROM usage_policy_revision LOOP
    -- The lane of a revision is the lane of the one receipt that published it.
    SELECT coalesce(array_agg(DISTINCT lane_id), ARRAY[]::uuid[])
    INTO lanes
    FROM usage_admin_action
    WHERE kind = 'publish_policy'
      AND scope_kind = r.scope_kind
      AND scope_key = r.scope_key
      AND result_revision = r.revision;
    IF cardinality(lanes) <> 1 THEN
      RAISE EXCEPTION
        'usage_policy_revision lane backfill refused: publish receipts name % lanes for %/% revision %',
        cardinality(lanes), r.scope_kind, r.scope_key, r.revision;
    END IF;
    UPDATE usage_policy_revision SET lane_id = lanes[1]
    WHERE scope_kind = r.scope_kind AND scope_key = r.scope_key AND revision = r.revision;
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ALTER COLUMN "lane_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_policy_revision" DROP CONSTRAINT "usage_policy_revision_pk";--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ADD CONSTRAINT "usage_policy_revision_pk" PRIMARY KEY("lane_id","scope_kind","scope_key","revision");--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ADD CONSTRAINT "usage_policy_revision_lane_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."usage_lane"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_policy_fk" FOREIGN KEY ("lane_id","scope_kind","scope_key","result_revision") REFERENCES "public"."usage_policy_revision"("lane_id","scope_kind","scope_key","revision") ON DELETE restrict ON UPDATE restrict;
