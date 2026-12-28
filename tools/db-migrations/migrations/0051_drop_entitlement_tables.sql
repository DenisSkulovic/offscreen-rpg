-- Drops the feature tables: no product feature exists, and nothing reads or writes them. A row in one of them
-- stops the migration, and nothing is dropped. The lock keeps a row from being written after the check.
DO $$
DECLARE
  dropped text;
  found boolean;
BEGIN
  FOREACH dropped IN ARRAY ARRAY['entitlement_feature', 'entitlement_change'] LOOP
    EXECUTE format('LOCK TABLE %I IN ACCESS EXCLUSIVE MODE', dropped);
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I)', dropped) INTO found;
    IF found THEN
      RAISE EXCEPTION '0051: % holds rows', dropped;
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
-- One statement, so the foreign key among them needs no order; one from any other table refuses it.
DROP TABLE "entitlement_change", "entitlement_feature";
