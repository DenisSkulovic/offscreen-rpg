-- Written by hand. Fills the records of adopters that are missing, as 0070 did (STY-80): a program
-- from before 0070 that still ran after it wrote references without them, and an erasure of a
-- collection or a story can be refused for as long as one is missing (STY-98).
-- Locks: ACCESS SHARE on story_configuration_reference and ROW EXCLUSIVE on collection_adoption, so
-- no read and no write of either waits. The foreign key locks each newly recorded edition FOR KEY
-- SHARE until the run commits: a deletion of such an edition waits, an edit of it does not.
-- Duration: one pass over the references. With 1,000,000 of them, measured on a developer's machine
-- with fsync off, about 9 s when no record was there and 2 s when all were. The runner ends a
-- statement after 60 s, and the run then changes nothing.
-- The program before this migration may keep running: since 0070 every program writes the record
-- with the reference. A program from before 0070 must be stopped first, or what it writes afterwards
-- stays unrecorded. No erasure of a story may run beside it, or a record of a reference that goes
-- meanwhile can be left behind; no program asks for one yet.
INSERT INTO "public"."collection_adoption" ("collection_id", "edition", "adopter_id")
SELECT DISTINCT "collection_id", "edition", "story_id" FROM "public"."story_configuration_reference"
ON CONFLICT DO NOTHING;
