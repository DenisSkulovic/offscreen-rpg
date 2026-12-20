DO $$
DECLARE
	legacy_features integer;
	legacy_changes integer;
BEGIN
	SELECT count(*) INTO legacy_features FROM "entitlement_feature" WHERE feature <> 'live_writing' OR "daily_limit" IS NOT NULL;
	SELECT count(*) INTO legacy_changes FROM "entitlement_change" WHERE feature <> 'live_writing' OR "daily_limit" IS NOT NULL OR "previous_limit" IS NOT NULL;
	IF legacy_features + legacy_changes > 0 THEN
		RAISE EXCEPTION 'entitlement daily-step records remain (feature states: %, change records: %); the owner decides their retention before this migration runs', legacy_features, legacy_changes;
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "entitlement_feature" DROP CONSTRAINT "entitlement_feature_daily_limit_check";--> statement-breakpoint
ALTER TABLE "entitlement_feature" DROP CONSTRAINT "entitlement_feature_feature_check";--> statement-breakpoint
ALTER TABLE "entitlement_change" DROP COLUMN "previous_limit";--> statement-breakpoint
ALTER TABLE "entitlement_change" DROP COLUMN "daily_limit";--> statement-breakpoint
ALTER TABLE "entitlement_feature" DROP COLUMN "daily_limit";--> statement-breakpoint
ALTER TABLE "entitlement_feature" ADD CONSTRAINT "entitlement_feature_feature_check" CHECK (feature in ('live_writing'));
