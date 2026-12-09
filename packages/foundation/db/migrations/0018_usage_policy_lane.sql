ALTER TABLE "usage_admin_action" DROP CONSTRAINT "usage_admin_action_policy_fk";--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ADD COLUMN "lane_id" uuid;--> statement-breakpoint
DO $$
DECLARE
  r record;
  lanes uuid[];
  revived text;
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
  -- Until now the newest revision of a scope applied to every lane. A live lane whose own
  -- newest revision is older and different must not become effective again: refuse.
  SELECT string_agg(
    format('%s/%s live revision %s, superseded by revision %s', live.scope_kind, live.scope_key, live.revision, shared.revision),
    '; ')
  INTO revived
  FROM (
    SELECT DISTINCT ON (p.lane_id, p.scope_kind, p.scope_key) p.scope_kind, p.scope_key, p.revision, p.rules
    FROM usage_policy_revision p JOIN usage_lane l ON l.id = p.lane_id
    WHERE l.transport = 'live'
    ORDER BY p.lane_id, p.scope_kind, p.scope_key, p.revision DESC
  ) live
  JOIN (
    SELECT DISTINCT ON (scope_kind, scope_key) scope_kind, scope_key, revision, rules
    FROM usage_policy_revision
    ORDER BY scope_kind, scope_key, revision DESC
  ) shared USING (scope_kind, scope_key)
  WHERE live.revision < shared.revision AND live.rules <> shared.rules;
  IF revived IS NOT NULL THEN
    RAISE EXCEPTION 'usage_policy_revision lane backfill refused: an older live policy would take effect again: %', revived;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ALTER COLUMN "lane_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_policy_revision" DROP CONSTRAINT "usage_policy_revision_pk";--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ADD CONSTRAINT "usage_policy_revision_pk" PRIMARY KEY("lane_id","scope_kind","scope_key","revision");--> statement-breakpoint
ALTER TABLE "usage_policy_revision" ADD CONSTRAINT "usage_policy_revision_lane_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."usage_lane"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "usage_admin_action" ADD CONSTRAINT "usage_admin_action_policy_fk" FOREIGN KEY ("lane_id","scope_kind","scope_key","result_revision") REFERENCES "public"."usage_policy_revision"("lane_id","scope_kind","scope_key","revision") ON DELETE restrict ON UPDATE restrict;
