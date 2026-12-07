# W6-01 | Proof

G01 and G02 results are in the [receipt](#receipt-2026-12-07); G03 is NOT RUN. Native gates run on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`, serially. Without the variable they report NOT RUN. No paid call.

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

## Receipt (2026-12-07)

Candidate `72129f4b7a`, containing target `e6b618299`. Node 24.19.0.

| Gate | Result |
| --- | --- |
| G01, Change scope | PASS. Build and typecheck pass; unit tests: `@offscreen/stories` 36/36, `@offscreen/story-play` 96/96, `@offscreen/db` 45/45, `@offscreen/db-migrations` 12/12 plus 11/11 rolling guards; `check:schema` ok |
| G01, changed-file lint and module-graph tests | PASS. eslint on every changed TypeScript file; module-graph tests 39/39 |
| Repository-wide lint and module-graph run | **FAIL at the target baseline, no candidate difference** (below). Joined on the same baseline disposition as W6-02 |
| G02 | PASS. `test:integration`, serial, 0 skipped, disposable PostgreSQL 18.7 (loopback, removed afterwards): `@offscreen/stories` 32/32, `@offscreen/story-play` 148/148 |
| G03 | NOT RUN (acceptance lead, with W6-06) |

**Baseline comparison** (target `e6b618299` against `cdd054482`; the later commit changes tests only and its changed files were linted again):
- `eslint . --max-warnings 0`: the same set of findings on both, none added or removed.
- `pnpm lint:deps`: the same 1 error and 12 warnings. `pnpm lint:deps:test`: 18 pass, 1 fail on both.
- `module-graph.mjs`: `fail` on both with the same findings; the candidate has one more source edge.
- `pnpm turbo run build typecheck test`: 68 of 69 tasks; `@offscreen/content-packages#test` fails as on the target.

Owners of the `lint:deps` items and of the `content-packages` case are in the group register.

**Migration:** `0010_fearless_scarlet_spider`: the two settings columns and six origin columns on `story_configuration` with their checks; existing rows take the custom-world default and both column defaults are dropped in the same migration.

**Independent review:** no Critical or High over `e6b618299..cdd054482`. Its test gaps (save held to the stored ceiling, capture of the pinned profile revision, launch refusal) and one formatting miss are fixed at `72129f4b7a`; its stale-packet finding is closed by this archive.

**For consumers:**
- W6-06 passes the prepared release's `locks` in a stable order: `origin` is part of the create intent.
- Story Play's launch returns `invalid-settings` as `invalid-input` with `story.creativeSettings: <code>` issues. A client-facing refusal code belongs to W6-06 and W6-08.

**Residual, recorded:**
- Low (Story Play owner): the "Export safety" native case scans other packages' `build/` output, so it fails after a workspace-wide `test` run until those folders are removed.

