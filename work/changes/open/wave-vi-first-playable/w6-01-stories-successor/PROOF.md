# W6-01 | Proof

All NOT RUN at planning. Native gates run on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`, serially. Without the variable they report NOT RUN. No paid call.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Build, typecheck and unit tests for `@offscreen/stories` and `@offscreen/story-play` (the integration target must still build after the schema change); `tools/db-migrations` tests; module graph; lint |
| G02 native (worker, T05) | Join | The existing Stories suites pass with `creativeSettings`, plus the cases below |
| G03 Stories acceptance (acceptance lead, with W6-06) | Group acceptance | SCP §11 Stories rows through the launch route |

## G02 cases

- **Migration backfill.** Apply migrations up to the previous head and create two stories with two revisions each. Apply the new migration:
  - every row has the backfill settings and `settings_schema_version = 1`;
  - no default remains on either column (`information_schema.columns.column_default` is null);
  - an insert without `creative_settings` fails `NOT NULL`.
- **Provenance.**
  - A create with a template origin stores the trio on revision 1. A save makes revision 2 with NULL trios, and `readCaptureForAdmission` still reports the origin.
  - The admin connection is refused, by named CHECK, for each of:
    - a partial trio;
    - both trios;
    - a trio on revision 2;
    - a non-hex digest.
- **Settings.**
  - A custom create without `inventionCeiling` is `invalid-settings`, and no rows are written (counts unchanged).
  - A prepared create with the Bell ceiling and `characters: broad` is accepted; `places: broad` is `invalid-settings`.
  - With a lock on `invention.places`, a save that changes `places` is `invalid-settings` and one that keeps it succeeds.
  - A NUL-bearing override is refused at parse.
- **Replay identity.**
  - Two concurrent identical creates with the same origin converge on one story.
  - The same key with a different origin, or different settings, is `operation-conflict`.
  - A `v: 1` receipt row inserted by the admin connection under the same key is `operation-conflict`, never a replay.
- **Capture.** After a profile with `creativeDefaults` and a `tone` override, `effectiveSettings` has the override's `tone` and the profile's other fields. With a `null` profile default it has the overrides alone.
- **Composition.** The existing case "a createStoryInTransaction composes in a caller-owned transaction" passes with an `origin`; a caller rollback leaves no rows.
